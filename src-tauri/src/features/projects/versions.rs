use super::error::ProjectError;
use crate::utils::json_file;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

static VERSION_WRITES: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum VersionReason {
    Manual,
    BeforeAi,
    BeforeRestore,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagramVersion {
    pub id: u64,
    pub created_at: u64,
    pub reason: VersionReason,
    pub source: String,
}

#[derive(Default, Deserialize, Serialize)]
struct StoredVersions {
    versions: Vec<DiagramVersion>,
    imported: BTreeSet<String>,
}

pub struct VersionHistory {
    path: PathBuf,
}

impl VersionHistory {
    pub fn new(directory: PathBuf, id: Uuid) -> Self {
        Self {
            path: directory.join("stable").join(format!("{id}.json")),
        }
    }

    fn stored(&self) -> Result<StoredVersions, ProjectError> {
        json_file::read_or_default(&self.path)
            .map_err(|error| ProjectError::io("read version history", error))
    }

    pub fn read(&self) -> Result<Vec<DiagramVersion>, ProjectError> {
        Ok(self.stored()?.versions)
    }

    pub fn checkpoint(&self, source: String, reason: VersionReason) -> Result<(), ProjectError> {
        let _lock = VERSION_WRITES
            .lock()
            .map_err(|error| ProjectError::io("lock version history", error))?;
        let mut stored = self.stored()?;
        stored.versions.push(DiagramVersion {
            id: next_id(&stored.versions),
            created_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            reason,
            source,
        });
        self.save(&stored)
    }

    pub fn import(
        &self,
        histories: Vec<(String, Vec<DiagramVersion>)>,
    ) -> Result<(), ProjectError> {
        let _lock = VERSION_WRITES
            .lock()
            .map_err(|error| ProjectError::io("lock version history", error))?;
        let mut stored = self.stored()?;
        let mut changed = false;
        let mut next = next_id(&stored.versions);
        for (key, versions) in histories {
            if stored.imported.insert(key) {
                changed = true;
                for mut version in versions {
                    version.id = next;
                    next += 1;
                    stored.versions.push(version);
                }
            }
        }
        if changed {
            stored
                .versions
                .sort_by_key(|version| (version.created_at, version.id));
            self.save(&stored)?;
        }
        Ok(())
    }

    fn save(&self, stored: &StoredVersions) -> Result<(), ProjectError> {
        json_file::write(&self.path, stored)
            .map_err(|error| ProjectError::io("save version history", error))
    }
}

fn next_id(versions: &[DiagramVersion]) -> u64 {
    versions.iter().map(|version| version.id).max().unwrap_or(0) + 1
}
