use super::super::{
    model::{ModelEdit, ModelSources},
    versions::{DiagramVersion, VersionHistory, VersionReason},
};
use super::*;
use std::collections::BTreeSet;
use std::fs;

fn changed() -> ProjectError {
    ProjectError::new(
        "modelChanged",
        "This model has changed. Reload and review a new proposal before applying it.",
    )
}

fn encode(sources: &ModelSources) -> Result<String, ProjectError> {
    serde_json::to_string(sources).map_err(|e| ProjectError::io("serialize model", e))
}

impl ProjectService {
    // The configuration identifies the model boundary. All stored paths are model-relative.
    pub(crate) fn model_directory(
        &self,
        project: &str,
        config: &str,
    ) -> Result<PathBuf, ProjectError> {
        let root = self.project_root(project)?;
        let file = self.existing_entry(&root, config, EntryKind::File)?;
        let dir = file.parent().unwrap();
        if !is_likec4_config(&file) || likec4::nearest_model(&root, dir)?.as_ref() != Some(&file) {
            return Err(ProjectError::invalid_path(
                "Choose this model's configuration file.",
            ));
        }
        Ok(dir.into())
    }

    pub(crate) fn model_sources(
        &self,
        project: &str,
        config: &str,
    ) -> Result<ModelSources, ProjectError> {
        let dir = self.model_directory(project, config)?;
        let mut paths = vec![dir.join(Path::new(config).file_name().unwrap())];
        likec4::collect_sources(&dir, &mut paths)?;
        paths
            .into_iter()
            .map(|file| {
                Ok((
                    relative_path(&dir, &file)?,
                    read_text_file(&file).map_err(|e| ProjectError::io("read model", e))?,
                ))
            })
            .collect()
    }

    pub fn model_versions(
        &self,
        project: &str,
        config: &str,
        storage: PathBuf,
        save: bool,
    ) -> Result<Vec<DiagramVersion>, ProjectError> {
        let _lock = lock_project_write()?;
        let dir = self.model_directory(project, config)?;
        let identity = self.resolve_identity(project, &dir, DocumentType::Model)?;
        let history = VersionHistory::new(storage, identity.id);
        if save {
            history.checkpoint(
                encode(&self.model_sources(project, config)?)?,
                VersionReason::Manual,
            )?;
        }
        history.read()
    }

    pub fn apply_model(
        &self,
        project: &str,
        config: &str,
        storage: PathBuf,
        expected: ModelSources,
        edit: ModelEdit,
    ) -> Result<(), ProjectError> {
        let _lock = lock_project_write()?;
        let dir = self.model_directory(project, config)?;
        let current = self.model_sources(project, config)?;
        if current != expected {
            return Err(changed());
        }
        let identity = self.resolve_identity(project, &dir, DocumentType::Model)?;
        let history = VersionHistory::new(storage, identity.id);
        let (next, reason) = match edit {
            ModelEdit::Proposal { sources } => {
                // AI may only add and replace sources. Deletion or configuration
                // changes are only possible when restoring a local checkpoint.
                if current.iter().any(|(path, value)| {
                    !sources.contains_key(path)
                        || (is_likec4_config(Path::new(path)) && sources.get(path) != Some(value))
                }) {
                    return Err(ProjectError::invalid_path(
                        "A proposal must preserve all files and the model configuration.",
                    ));
                }
                (sources, VersionReason::BeforeAi)
            }
            ModelEdit::Restore { id } => {
                let snapshot = history
                    .read()?
                    .into_iter()
                    .find(|v| v.id == id)
                    .ok_or_else(|| ProjectError::invalid_path("Snapshot no longer exists."))?;
                let files: ModelSources = serde_json::from_str(&snapshot.source)
                    .map_err(|e| ProjectError::io("read model snapshot", e))?;
                (files, VersionReason::BeforeRestore)
            }
        };
        if next == current {
            return Err(ProjectError::invalid_path(
                "The model already contains these changes.",
            ));
        }
        let config_name = Path::new(config).file_name().unwrap().to_string_lossy();
        if !next.contains_key(config_name.as_ref()) {
            return Err(changed());
        }
        let names: BTreeSet<_> = current
            .keys()
            .chain(next.keys())
            .filter(|p| current.get(*p) != next.get(*p))
            .collect();
        for path in &names {
            validate_target(&dir, path, &config_name)?;
        }
        history.checkpoint(encode(&current)?, reason)?;
        let mut created_dirs = vec![];
        let mut written: Vec<&String> = vec![];
        let result = (|| {
            for path in names {
                validate_target(&dir, path, &config_name)?;
                let dest = dir.join(path);
                if !current.contains_key(path) {
                    let mut parent = dir.clone();
                    for component in Path::new(path).parent().unwrap().components() {
                        parent.push(component);
                        if !parent.exists() {
                            create_directory(&parent)
                                .map_err(|e| ProjectError::io("create model subfolder", e))?;
                            created_dirs.push(parent.clone());
                        }
                    }
                }
                ensure_parent_contained(&dir, dest.parent().unwrap())?;
                write_if_unchanged(&dest, current.get(path), next.get(path))?;
                written.push(path);
            }
            if self.model_sources(project, config)? != next {
                return Err(changed());
            }
            Ok(())
        })();
        if let Err(cause) = result {
            let mut failed = false;
            for path in written.into_iter().rev() {
                if validate_target(&dir, path, &config_name)
                    .and_then(|_| {
                        write_if_unchanged(&dir.join(path), next.get(path), current.get(path))
                    })
                    .is_err()
                {
                    failed = true;
                }
            }
            for path in created_dirs.iter().rev() {
                let _ = fs::remove_dir(path);
            }
            if failed {
                return Err(ProjectError::new("rollbackFailed","Some files changed during rollback. Check the files and restore the automatic snapshot in Version history."));
            }
            return Err(cause);
        }
        Ok(())
    }
}

fn validate_target(dir: &Path, path: &str, config: &str) -> Result<(), ProjectError> {
    let relative = validate_relative_path(path)?;
    if path.contains(['\\', ':'])
        || path.split('/').any(|p| {
            p.is_empty()
                || p == "."
                || p == ".."
                || p.ends_with(['.', ' '])
                || p.eq_ignore_ascii_case(".git")
                || p.eq_ignore_ascii_case("node_modules")
                || p.chars().any(char::is_control)
        })
        || (path != config && !is_likec4_source(&relative))
    {
        return Err(ProjectError::invalid_path(
            "Changes must target LikeC4 sources inside this model.",
        ));
    }
    let mut parent = dir.to_owned();
    for component in relative.parent().unwrap().components() {
        parent.push(component);
        match entry_type(&parent) {
            Ok(EntryType::Directory)
                if likec4::nearest_model(dir, &parent)?
                    .as_deref()
                    .and_then(Path::parent)
                    == Some(dir) =>
            {
                ()
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            _ => {
                return Err(ProjectError::invalid_path(
                    "Target crosses a model boundary or a symbolic link.",
                ))
            }
        }
    }
    match entry_type(&dir.join(relative)) {
        Ok(EntryType::File) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        _ => Err(ProjectError::invalid_path(
            "The target is not a regular file.",
        )),
    }
}

fn write_if_unchanged(
    path: &Path,
    old: Option<&String>,
    new: Option<&String>,
) -> Result<(), ProjectError> {
    if let Some(expected) = old {
        if read_text_file(path).as_ref().ok() != Some(expected) {
            return Err(changed());
        }
    }
    match (old, new) {
        (None, Some(text)) => create_file(path, text),
        (Some(_), Some(text)) => replace_text_file(path, text),
        (Some(_), None) => fs::remove_file(path),
        _ => Ok(()),
    }
    .map_err(|e| ProjectError::io("apply model changes", e))
}
