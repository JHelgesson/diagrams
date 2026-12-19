use crate::{
    features::{
        ai::{chat_history::ChatHistory, model::DiagramChatExchange},
        projects::{
            error::ProjectError,
            service::{
                identities::{DocumentIdentity, DocumentType},
                ProjectService,
            },
            versions::{DiagramVersion, VersionHistory},
        },
    },
    utils::json_file,
};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

const BACKUP: &str = "history-before-stable-ids";
const REPORT: &str = "stable-id-recovery.json";

const SOURCES: &[(&str, bool, bool)] = &[
    ("diagram-chats", false, true),
    ("diagram-versions", false, false),
    ("likec4-chats", true, true),
    ("likec4-versions", true, false),
];

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecoveryReport {
    chat_files: usize,
    exchanges: usize,
    snapshot_files: usize,
    snapshots: usize,
    unmatched_files: usize,
    unreadable_files: usize,
}

struct LegacyFile {
    key: String,
    path: PathBuf,
    modified: SystemTime,
}

fn legacy_files(directory: &Path) -> io::Result<Vec<LegacyFile>> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry?;
        let path = entry.path();
        if path.extension().is_none_or(|extension| extension != "json")
            || !entry.file_type()?.is_file()
        {
            continue;
        }
        let Some(key) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };
        if file_stamp(key).is_none() {
            continue;
        }
        files.push(LegacyFile {
            key: key.to_owned(),
            path,
            modified: entry.metadata()?.modified().unwrap_or(UNIX_EPOCH),
        });
    }
    Ok(files)
}

// Legacy keys include a device number that can change after a volume is remounted.
fn file_stamp(key: &str) -> Option<&str> {
    let (device, stamp) = key.split_once('-')?;
    let (number, created) = stamp.split_once('-')?;
    let hex = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_hexdigit());
    (hex(device) && hex(number) && hex(created)).then_some(stamp)
}

fn match_document<'a>(
    key: &str,
    documents: &'a [DocumentIdentity],
    model: bool,
    chat: bool,
) -> Option<(&'a DocumentIdentity, bool)> {
    let stamp = file_stamp(key)?;
    let mut matches = documents.iter().filter(|document| {
        let suitable = if model {
            document.kind == DocumentType::Model
        } else {
            document.kind == DocumentType::Diagram
                || (!chat && document.kind == DocumentType::Drawing)
        };
        suitable && document.file_identity.as_deref().and_then(file_stamp) == Some(stamp)
    });
    let first = matches.next()?;
    // Even an apparent exact match could be an alias when another volume
    // has the same file number and creation time, or a hard link exists.
    if matches.next().is_some() {
        return None;
    }
    Some((first, first.file_identity.as_deref() == Some(key)))
}

pub fn recover(service: &ProjectService, local_data: &Path) -> Result<(), ProjectError> {
    if local_data.join(REPORT).is_file() {
        return Ok(());
    }
    recover_inner(service, local_data)
        .map_err(|error| ProjectError::io("recover local history", error))
}

fn recover_inner(service: &ProjectService, local_data: &Path) -> io::Result<()> {
    let groups = SOURCES
        .iter()
        .map(|(name, model, chat)| {
            let directory = local_data.join(name);
            let files = legacy_files(&directory)?;
            Ok((directory, *model, *chat, files))
        })
        .collect::<io::Result<Vec<_>>>()?;

    // Keep an independent byte-for-byte copy before creating any migrated history.
    if groups.iter().any(|(_, _, _, files)| !files.is_empty()) && !local_data.join(BACKUP).is_dir()
    {
        let backup = tempfile::Builder::new()
            .prefix(".history-backup-")
            .tempdir_in(local_data)?;
        for (directory, _, _, files) in &groups {
            if files.is_empty() {
                continue;
            }
            let target = backup.path().join(directory.file_name().unwrap());
            fs::create_dir(&target)?;
            for file in files {
                let copy = target.join(file.path.file_name().unwrap());
                fs::copy(&file.path, &copy)?;
                fs::File::open(copy)?.sync_all()?;
            }
        }
        fs::rename(backup.path(), local_data.join(BACKUP))?;
    }

    let documents = service
        .document_inventory()
        .map_err(|error| io::Error::other(error.message))?;
    let mut report = RecoveryReport::default();
    for (directory, model, chat, files) in groups {
        let mut by_document: BTreeMap<Uuid, Vec<(bool, LegacyFile)>> = BTreeMap::new();
        for file in files {
            if let Some((document, exact)) = match_document(&file.key, &documents, model, chat) {
                by_document
                    .entry(document.id)
                    .or_default()
                    .push((exact, file));
            } else {
                report.unmatched_files += 1;
            }
        }
        for (id, mut files) in by_document {
            // If history is split, prefer the currently attached thread, then
            // the most recently written one. Neither criterion orders its messages
            // relative to messages in another thread.
            files.sort_by(|(exact_a, a), (exact_b, b)| {
                exact_b
                    .cmp(exact_a)
                    .then_with(|| b.modified.cmp(&a.modified))
                    .then_with(|| a.key.cmp(&b.key))
            });
            if chat {
                let histories = read_histories::<DiagramChatExchange>(files, &mut report);
                report.chat_files += histories.len();
                report.exchanges += histories
                    .iter()
                    .map(|(_, exchanges)| exchanges.len())
                    .sum::<usize>();
                ChatHistory::new(&directory, id)
                    .import(histories)
                    .map_err(|error| io::Error::other(error.message))?;
            } else {
                let histories = read_histories::<DiagramVersion>(files, &mut report);
                report.snapshot_files += histories.len();
                report.snapshots += histories
                    .iter()
                    .map(|(_, versions)| versions.len())
                    .sum::<usize>();
                VersionHistory::new(directory.clone(), id)
                    .import(histories)
                    .map_err(|error| io::Error::other(error.message))?;
            }
        }
    }
    json_file::write(&local_data.join(REPORT), &report)
}

fn read_histories<T: serde::de::DeserializeOwned>(
    files: Vec<(bool, LegacyFile)>,
    report: &mut RecoveryReport,
) -> Vec<(String, Vec<T>)> {
    files
        .into_iter()
        .filter_map(|(_, file)| match json_file::read(&file.path) {
            Ok(data) => Some((file.key, data)),
            Err(_) => {
                report.unreadable_files += 1;
                None
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{features::projects::versions::VersionReason, utils::file_identity::path_identity};

    #[test]
    fn migrates_split_chats_and_snapshots_once_with_originals_preserved() {
        let temp = tempfile::tempdir().unwrap();
        let projects = temp.path().join("projects");
        let service = ProjectService::new(projects.clone()).unwrap();
        service.create_project("Example").unwrap();
        let native = path_identity(&projects.join("Example/diagram.mmd")).unwrap();
        let stamp = file_stamp(&native).unwrap();
        let moved = format!("7fff0000-{stamp}");

        let data = temp.path().join("data");
        let chats = data.join("diagram-chats");
        let snapshots = data.join("diagram-versions");
        let write_chat = |key: &str, question: &str| {
            json_file::write(
                &chats.join(format!("{key}.json")),
                &serde_json::json!([{
                    "question":question,"reply":"Answer","source":"flowchart LR\nA-->B"
                }]),
            )
            .unwrap();
        };
        write_chat(&native, "Current");
        write_chat(&moved, "Recovered");
        write_chat("7fff0000-1-2", "Unmatched");
        for (key, created_at) in [(&native, 20), (&moved, 10)] {
            json_file::write(
                &snapshots.join(format!("{key}.json")),
                &vec![DiagramVersion {
                    id: 1,
                    created_at,
                    reason: VersionReason::Manual,
                    source: created_at.to_string(),
                }],
            )
            .unwrap();
        }
        let backup_file = data
            .join(BACKUP)
            .join("diagram-chats")
            .join(format!("{moved}.json"));
        recover(&service, &data).unwrap();
        assert_eq!(
            fs::read(backup_file).unwrap(),
            fs::read(chats.join(format!("{moved}.json"))).unwrap()
        );

        let id = service
            .visual_identity("Example", "diagram.mmd")
            .unwrap()
            .id;
        let history = ChatHistory::new(&chats, id);
        let versions = VersionHistory::new(snapshots, id);
        // A restart after a partially completed run must not add duplicates.
        fs::remove_file(data.join(REPORT)).unwrap();
        recover(&service, &data).unwrap();
        let transcript = history.transcript().unwrap();
        assert_eq!(transcript.current.len(), 1);
        assert_eq!(transcript.current[0].question, "Current");
        assert_eq!(transcript.recovered.len(), 1);
        assert_eq!(transcript.recovered[0][0].question, "Recovered");
        let versions = versions.read().unwrap();
        assert_eq!(
            versions
                .iter()
                .map(|version| version.created_at)
                .collect::<Vec<_>>(),
            [10, 20]
        );
        assert_ne!(versions[0].id, versions[1].id);
        let report: serde_json::Value = json_file::read(&data.join(REPORT)).unwrap();
        assert_eq!(report["unmatchedFiles"], 1);
    }

    #[test]
    fn skips_matches_that_could_belong_to_multiple_documents() {
        let document = |file_identity: &str| DocumentIdentity {
            id: Uuid::new_v4(),
            kind: DocumentType::Diagram,
            file_identity: Some(file_identity.into()),
        };
        let candidates = [document("1-2-3"), document("4-2-3")];
        assert!(match_document("1-2-3", &candidates, false, true).is_none());
        assert_eq!(
            match_document("9-2-3", &candidates[..1], false, true)
                .unwrap()
                .0
                .id,
            candidates[0].id
        );
    }
}
