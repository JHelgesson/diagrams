use super::{error::AiError, model::DiagramChatExchange};
use crate::utils::json_file;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    sync::Mutex,
};
use uuid::Uuid;

static HISTORY_WRITES: Mutex<()> = Mutex::new(());

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredChat {
    pub current: Vec<DiagramChatExchange>,
    pub recovered: Vec<Vec<DiagramChatExchange>>,
    #[serde(skip_serializing_if = "BTreeSet::is_empty", default)]
    imported: BTreeSet<String>,
}

#[derive(Serialize)]
pub struct ChatTranscript {
    pub current: Vec<DiagramChatExchange>,
    pub recovered: Vec<Vec<DiagramChatExchange>>,
}

pub(crate) struct ChatHistory {
    path: PathBuf,
}

impl ChatHistory {
    pub fn new(directory: &Path, id: Uuid) -> Self {
        Self {
            path: directory.join("stable").join(format!("{id}.json")),
        }
    }

    fn stored(&self) -> Result<StoredChat, AiError> {
        json_file::read_or_default(&self.path)
            .map_err(|error| history_error("read chat history", error))
    }

    pub fn transcript(&self) -> Result<ChatTranscript, AiError> {
        let stored = self.stored()?;
        Ok(ChatTranscript {
            current: stored.current,
            recovered: stored.recovered,
        })
    }

    pub fn read(&self) -> Result<Vec<DiagramChatExchange>, AiError> {
        Ok(self.stored()?.current)
    }

    pub fn append(
        &self,
        exchange: DiagramChatExchange,
    ) -> Result<Vec<DiagramChatExchange>, AiError> {
        let _lock = HISTORY_WRITES
            .lock()
            .map_err(|error| history_error("lock chat history", error))?;
        let mut stored = self.stored()?;
        stored.current.push(exchange);
        self.save(&stored)?;
        Ok(stored.current)
    }

    // Sources arrive in order of preference. Keep alternative threads separate
    // because legacy exchanges have no timestamps or shared conversation ID.
    pub fn import(&self, threads: Vec<(String, Vec<DiagramChatExchange>)>) -> Result<(), AiError> {
        let _lock = HISTORY_WRITES
            .lock()
            .map_err(|error| history_error("lock chat history", error))?;
        let mut stored = self.stored()?;
        let mut changed = false;
        for (key, exchanges) in threads {
            if stored.imported.insert(key) {
                changed = true;
                if !exchanges.is_empty() {
                    if stored.current.is_empty() {
                        stored.current = exchanges;
                    } else {
                        stored.recovered.push(exchanges);
                    }
                }
            }
        }
        if changed {
            self.save(&stored)?;
        }
        Ok(())
    }

    fn save(&self, stored: &StoredChat) -> Result<(), AiError> {
        json_file::write(&self.path, stored)
            .map_err(|error| history_error("save chat history", error))
    }
}

fn history_error(action: &str, error: impl std::fmt::Display) -> AiError {
    AiError::new("chatHistoryError", format!("Could not {action}: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        features::projects::service::ProjectService, utils::filesystem::replace_text_file,
    };
    use std::fs;

    #[test]
    fn history_survives_atomic_replace_and_external_rename() {
        let temp = tempfile::tempdir().unwrap();
        let projects = temp.path().join("projects");
        let service = ProjectService::new(projects.clone()).unwrap();
        service.create_project("Example").unwrap();
        let root = projects.join("Example");
        let chat_directory = temp.path().join("chat-history");
        let original = root.join("diagram.mmd");
        let id = service
            .visual_identity("Example", "diagram.mmd")
            .unwrap()
            .id;
        let history = ChatHistory::new(&chat_directory, id);
        let before = history
            .append(DiagramChatExchange {
                question: "What happens after A?".into(),
                reply: "B follows A.".into(),
                source: "flowchart LR\nA --> B".into(),
                interrupted: false,
                mode: Default::default(),
                context_paths: Vec::new(),
                context_target: None,
            })
            .unwrap();

        replace_text_file(&original, "flowchart LR\nA --> C").unwrap();
        assert_eq!(
            service
                .visual_identity("Example", "diagram.mmd")
                .unwrap()
                .id,
            id
        );

        let subfolder = root.join("diagrams");
        fs::create_dir(&subfolder).unwrap();
        let renamed = subfolder.join("renamed.mmd");
        fs::rename(&original, &renamed).unwrap();
        let service = ProjectService::new(projects).unwrap();
        let reopened = service
            .visual_identity("Example", "diagrams/renamed.mmd")
            .unwrap();
        assert_eq!(
            ChatHistory::new(&chat_directory, reopened.id)
                .read()
                .unwrap(),
            before
        );

        fs::copy(&renamed, &original).unwrap();
        let copy = service.visual_identity("Example", "diagram.mmd").unwrap();
        assert!(ChatHistory::new(&chat_directory, copy.id)
            .read()
            .unwrap()
            .is_empty());
    }
}
