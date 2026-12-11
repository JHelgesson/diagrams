use super::error::ProjectError;
use crate::utils::file_identity::file_identity;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{self, BufReader, BufWriter, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tempfile::NamedTempFile;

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

pub struct VersionHistory {
    directory: PathBuf,
    path: PathBuf,
}

impl VersionHistory {
    pub fn new(directory: PathBuf, diagram: &Path) -> Result<Self, ProjectError> {
        let id = File::open(diagram)
            .and_then(|file| file_identity(&file))
            .map_err(|error| ProjectError::io("identify diagram", error))?;
        let path = directory.join(format!("{id}.json"));
        Ok(Self { directory, path })
    }

    pub fn read(&self) -> Result<Vec<DiagramVersion>, ProjectError> {
        match File::open(&self.path) {
            Ok(file) => serde_json::from_reader(BufReader::new(file))
                .map_err(|error| ProjectError::io("read version history", error)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(error) => Err(ProjectError::io("open version history", error)),
        }
    }

    pub fn checkpoint(&self, source: String, reason: VersionReason) -> Result<(), ProjectError> {
        let _lock = VERSION_WRITES
            .lock()
            .map_err(|error| ProjectError::io("lock version history", error))?;
        let mut history = self.read()?;
        let id = history.last().map_or(1, |version| version.id + 1);
        history.push(DiagramVersion {
            id,
            created_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            reason,
            source,
        });

        fs::create_dir_all(&self.directory)
            .map_err(|error| ProjectError::io("create diagram versions directory", error))?;
        let mut file = NamedTempFile::new_in(&self.directory)
            .map_err(|error| ProjectError::io("create version history file", error))?;
        let mut writer = BufWriter::new(file.as_file_mut());
        serde_json::to_writer(&mut writer, &history)
            .map_err(|error| ProjectError::io("serialize version history", error))?;
        writer
            .flush()
            .map_err(|error| ProjectError::io("save version history", error))?;
        drop(writer);
        file.as_file()
            .sync_all()
            .map_err(|error| ProjectError::io("sync version history", error))?;
        file.persist(&self.path)
            .map_err(|error| ProjectError::io("replace version history", error.error))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checkpoints_are_independent_and_follow_a_renamed_diagram() {
        let root = tempfile::tempdir().unwrap();
        let directory = root.path().join("versions");
        let diagram = root.path().join("original.mmd");
        fs::write(&diagram, "A").unwrap();
        let storage = VersionHistory::new(directory.clone(), &diagram).unwrap();
        assert!(storage.read().unwrap().is_empty());
        storage
            .checkpoint("draft before AI".into(), VersionReason::BeforeAi)
            .unwrap();
        storage
            .checkpoint("draft before restore".into(), VersionReason::BeforeRestore)
            .unwrap();
        let renamed = root.path().join("renamed.mmd");
        fs::rename(diagram, &renamed).unwrap();
        let reopened = VersionHistory::new(directory.clone(), &renamed)
            .unwrap()
            .read()
            .unwrap();
        assert_eq!(
            reopened
                .iter()
                .map(|version| version.id)
                .collect::<Vec<_>>(),
            [1, 2]
        );
        assert_eq!(reopened[0].source, "draft before AI");
        assert_eq!(reopened[1].source, "draft before restore");
        let copy = root.path().join("copy.mmd");
        fs::copy(renamed, &copy).unwrap();
        assert!(VersionHistory::new(directory, &copy)
            .unwrap()
            .read()
            .unwrap()
            .is_empty());
    }
}
