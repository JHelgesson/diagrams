use super::*;
use crate::utils::{file_identity::path_identity, json_file};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

const MANIFEST: &str = ".thunkloom-identities.json";

#[derive(Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum DocumentType {
    Diagram,
    Drawing,
    Model,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocumentIdentity {
    pub id: Uuid,
    pub kind: DocumentType,
    pub file_identity: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Identities {
    documents: BTreeMap<String, DocumentIdentity>,
}

impl Identities {
    pub(super) fn read(root: &Path) -> Result<Self, ProjectError> {
        let path = root.join(MANIFEST);
        match entry_type(&path) {
            Ok(EntryType::File) => json_file::read(&path)
                .map_err(|error| ProjectError::io("read document identities", error)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(error) => Err(ProjectError::io("inspect document identities", error)),
            _ => Err(ProjectError::invalid_path(
                "The document identity manifest must be a regular file.",
            )),
        }
    }

    pub(super) fn save(&self, root: &Path) -> Result<(), ProjectError> {
        json_file::write(&root.join(MANIFEST), self)
            .map_err(|error| ProjectError::io("save document identities", error))
    }

    fn resolve(
        &mut self,
        root: &Path,
        file: &Path,
        kind: DocumentType,
    ) -> Result<(DocumentIdentity, bool), ProjectError> {
        let path = relative_path(root, file)?;
        let observed = path_identity(file).ok();
        if let Some(identity) = self.documents.get(&path).filter(|entry| entry.kind == kind) {
            // Path is the logical document slot. Editors may replace the file atomically.
            if observed.is_none() || identity.file_identity == observed {
                return Ok((identity.clone(), false));
            }
            let mut identity = identity.clone();
            identity.file_identity = observed;
            self.documents.insert(path, identity.clone());
            return Ok((identity, true));
        }

        // Reconnect external renames or moves inside the project when the old path is gone.
        // An existing source (including another hard link) always retains its identity.
        let mut moved = self.documents.iter().filter(|(old_path, identity)| {
            observed.is_some()
                && identity.kind == kind
                && identity.file_identity == observed
                && validate_relative_path(old_path).is_ok_and(|relative| {
                    matches!(entry_type(&root.join(relative)), Err(error) if error.kind() == std::io::ErrorKind::NotFound)
                })
        });
        let from = moved.next().map(|(old_path, _)| old_path.clone());
        let previous = if moved.next().is_none() {
            from.and_then(|key| self.documents.remove(&key))
        } else {
            None
        };
        let identity = previous.unwrap_or_else(|| DocumentIdentity {
            id: Uuid::new_v4(),
            kind,
            file_identity: observed,
        });
        self.documents.insert(path, identity.clone());
        Ok((identity, true))
    }

    pub(super) fn register_new(
        &mut self,
        root: &Path,
        file: &Path,
        kind: DocumentType,
    ) -> Result<(), ProjectError> {
        self.documents.insert(
            relative_path(root, file)?,
            DocumentIdentity {
                id: Uuid::new_v4(),
                kind,
                file_identity: path_identity(file).ok(),
            },
        );
        self.save(root)
    }

    pub(super) fn remap(&mut self, old: &str, new: Option<&str>, kind: EntryKind) -> bool {
        let prefix = format!("{old}/");
        let matches: Vec<_> = self
            .documents
            .keys()
            .filter_map(|path| {
                let suffix = if path == old {
                    ""
                } else if kind == EntryKind::Folder {
                    path.strip_prefix(&prefix)?
                } else {
                    return None;
                };
                let destination = new.map(|new| {
                    if suffix.is_empty() {
                        new.to_owned()
                    } else {
                        format!("{new}/{suffix}")
                    }
                });
                Some((path.clone(), destination))
            })
            .collect();

        for (path, destination) in &matches {
            if let Some(identity) = self.documents.remove(path) {
                if let Some(destination) = destination {
                    self.documents.insert(destination.clone(), identity);
                }
            }
        }
        !matches.is_empty()
    }
}

impl ProjectService {
    pub(crate) fn visual_identity(
        &self,
        project: &str,
        path: &str,
    ) -> Result<DocumentIdentity, ProjectError> {
        let _lock = lock_project_write()?;
        let file = self.visual_file(project, path)?;
        let kind = if is_drawing_path(&file) {
            DocumentType::Drawing
        } else {
            DocumentType::Diagram
        };
        self.resolve_identity(project, &file, kind)
    }

    pub(crate) fn model_identity(
        &self,
        project: &str,
        config: &str,
    ) -> Result<DocumentIdentity, ProjectError> {
        let _lock = lock_project_write()?;
        self.resolve_identity(
            project,
            &self.model_directory(project, config)?,
            DocumentType::Model,
        )
    }

    pub(super) fn resolve_identity(
        &self,
        project: &str,
        file: &Path,
        kind: DocumentType,
    ) -> Result<DocumentIdentity, ProjectError> {
        let root = self.project_root(project)?;
        let mut entries = Identities::read(&root)?;
        let (identity, changed) = entries.resolve(&root, file, kind)?;
        if changed {
            entries.save(&root)?;
        }
        Ok(identity)
    }

    pub(crate) fn document_inventory(&self) -> Result<Vec<DocumentIdentity>, ProjectError> {
        let _lock = lock_project_write()?;
        let mut documents = Vec::new();
        for project in self.list_projects()? {
            let root = self.project_root(&project.name)?;
            let mut entries = Identities::read(&root)?;
            let mut changed = false;
            for (file, kind) in inventory(&root)? {
                let (identity, updated) = entries.resolve(&root, &file, kind)?;
                documents.push(identity);
                changed |= updated;
            }
            if changed {
                entries.save(&root)?;
            }
        }
        Ok(documents)
    }
}

fn inventory(root: &Path) -> Result<HashMap<PathBuf, DocumentType>, ProjectError> {
    let mut documents = HashMap::new();
    let mut folders = vec![root.to_owned()];
    while let Some(folder) = folders.pop() {
        let entries = read_directory(&folder)
            .map_err(|error| ProjectError::io("scan project for document history", error))?;
        for entry in entries {
            match entry.entry_type {
                EntryType::Directory if !matches!(entry.name.as_str(), ".git" | "node_modules") => {
                    folders.push(entry.path);
                }
                EntryType::File if is_diagram_path(&entry.path) => {
                    documents.insert(entry.path, DocumentType::Diagram);
                }
                EntryType::File if is_drawing_path(&entry.path) => {
                    documents.insert(entry.path, DocumentType::Drawing);
                }
                EntryType::File if is_likec4_config(&entry.path) => {
                    documents.insert(folder.clone(), DocumentType::Model);
                }
                _ => {}
            }
        }
    }
    Ok(documents)
}
