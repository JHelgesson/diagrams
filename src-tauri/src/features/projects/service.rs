use super::{
    error::ProjectError,
    model::{
        compare_names, compare_nodes, ContextDocument, ContextSelection, CreateEntryRequest,
        EntryKind, Project, ProjectDiagramConfig, RenameEntryRequest, TreeNode,
    },
    path_security::{
        ensure_parent_contained, is_diagram_path, is_drawing_path, is_likec4_config,
        is_likec4_source, is_markdown_path, is_project_file, reject_symlink_components,
        relative_path, validate_diagram_path, validate_name, validate_relative_path,
    },
};
use crate::features::settings::model::DiagramConfigOverrides;
use crate::utils::filesystem::{
    canonicalize, create_directory, create_directory_all, create_file, entry_type, move_to_trash,
    path_exists, read_directory, read_text_file, remove_directory_all, rename, replace_text_file,
    write_text_file, EntryType,
};
use identities::{DocumentType, Identities};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
};

const PROJECT_CONFIG_FILE: &str = ".kumi-diagrams.json";
static PROJECT_WRITE: Mutex<()> = Mutex::new(());

fn lock_project_write() -> Result<MutexGuard<'static, ()>, ProjectError> {
    PROJECT_WRITE
        .lock()
        .map_err(|error| ProjectError::io("lock project for writing", error))
}

const STARTER_DIAGRAM: &str = r#"flowchart LR
  A[Client] --> B[API Gateway]
  B --> C{Authenticated?}
  C -->|Yes| D[Application]
  C -->|No| E[Sign in]
  D --> F[(Database)]
  D --> G[Message Queue]
  G --> H[Worker]"#;

pub struct ProjectService {
    root: PathBuf,
    move_entry_to_trash: Arc<dyn Fn(&Path) -> std::io::Result<()> + Send + Sync>,
}

pub(crate) mod identities;
mod likec4;
mod model_changes;

impl ProjectService {
    pub fn new(root: PathBuf) -> Result<Self, ProjectError> {
        Self::with_trash(root, Arc::new(move_to_trash))
    }

    #[cfg(test)]
    pub fn new_with_trash<F>(root: PathBuf, move_entry_to_trash: F) -> Result<Self, ProjectError>
    where
        F: Fn(&Path) -> std::io::Result<()> + Send + Sync + 'static,
    {
        Self::with_trash(root, Arc::new(move_entry_to_trash))
    }

    fn with_trash(
        root: PathBuf,
        move_entry_to_trash: Arc<dyn Fn(&Path) -> std::io::Result<()> + Send + Sync>,
    ) -> Result<Self, ProjectError> {
        create_directory_all(&root)
            .map_err(|error| ProjectError::io("create project root", error))?;
        let root_type =
            entry_type(&root).map_err(|error| ProjectError::io("inspect project root", error))?;
        if root_type != EntryType::Directory {
            return Err(ProjectError::invalid_path(
                "The project root must be a real directory.",
            ));
        }
        Ok(Self {
            root,
            move_entry_to_trash,
        })
    }

    pub fn list_projects(&self) -> Result<Vec<Project>, ProjectError> {
        let mut projects = Vec::new();
        let entries =
            read_directory(&self.root).map_err(|error| ProjectError::io("list projects", error))?;
        for entry in entries {
            if entry.entry_type == EntryType::Directory {
                projects.push(Project { name: entry.name });
            }
        }
        projects.sort_by(|left, right| compare_names(&left.name, &right.name));
        Ok(projects)
    }

    pub fn create_project(&self, name: &str) -> Result<Project, ProjectError> {
        validate_name(name, EntryKind::Folder)?;
        let _lock = lock_project_write()?;
        let path = self.root.join(name);
        match create_directory(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(ProjectError::new(
                    "alreadyExists",
                    format!("A project named \"{name}\" already exists."),
                ));
            }
            Err(error) => return Err(ProjectError::io("create project", error)),
        }

        let starter = path.join("diagram.mmd");
        let initialized = write_text_file(&starter, STARTER_DIAGRAM)
            .map_err(|error| ProjectError::io("create starter diagram", error))
            .and_then(|()| {
                Identities::default().register_new(&path, &starter, DocumentType::Diagram)
            });
        if let Err(error) = initialized {
            let _ = remove_directory_all(&path);
            return Err(error);
        }

        Ok(Project {
            name: name.to_owned(),
        })
    }

    pub fn list_project_tree(&self, project: &str) -> Result<Vec<TreeNode>, ProjectError> {
        let project_root = self.project_root(project)?;
        self.read_tree(&project_root, &project_root)
    }

    pub fn read_diagram(&self, project: &str, path: &str) -> Result<String, ProjectError> {
        let file = self.visual_file(project, path)?;
        read_text_file(&file).map_err(|error| ProjectError::io("read diagram", error))
    }

    // Reading and snapshotting are shared. Mermaid generation and configuration
    // continue to require a Mermaid file.
    pub(crate) fn visual_file(&self, project: &str, path: &str) -> Result<PathBuf, ProjectError> {
        if is_drawing_path(Path::new(path)) {
            return self.existing_entry(&self.project_root(project)?, path, EntryKind::File);
        }
        self.diagram_file(project, path)
    }

    pub fn write_drawing(
        &self,
        project: &str,
        path: &str,
        expected: &str,
        content: &str,
    ) -> Result<(), ProjectError> {
        if !is_drawing_path(Path::new(path)) {
            return Err(ProjectError::invalid_path("Choose an .excalidraw file."));
        }
        let scene: serde_json::Value = serde_json::from_str(content)
            .map_err(|_| ProjectError::new("invalidDrawing", "Invalid drawing JSON."))?;
        if scene["type"] != "excalidraw" || !scene["elements"].is_array() {
            return Err(ProjectError::new(
                "invalidDrawing",
                "Invalid Excalidraw scene.",
            ));
        }
        let _lock = lock_project_write()?;
        let file = self.visual_file(project, path)?;
        let saved = read_text_file(&file).map_err(|e| ProjectError::io("read drawing", e))?;
        if saved == content {
            return Ok(());
        }
        if saved != expected {
            return Err(ProjectError::new(
                "drawingChanged",
                "This drawing has changed on disk. Save a snapshot before reloading.",
            ));
        }
        write_text_file(&file, content).map_err(|e| ProjectError::io("save drawing", e))
    }

    pub fn write_diagram(
        &self,
        project: &str,
        path: &str,
        content: &str,
    ) -> Result<(), ProjectError> {
        let file = self.diagram_file(project, path)?;
        write_text_file(&file, content).map_err(|error| ProjectError::io("write diagram", error))
    }

    pub(crate) fn diagram_file(&self, project: &str, path: &str) -> Result<PathBuf, ProjectError> {
        let project_root = self.project_root(project)?;
        let file = self.existing_entry(&project_root, path, EntryKind::File)?;
        validate_diagram_path(&file)?;
        Ok(file)
    }

    pub fn read_context(&self, project: &str, path: &str) -> Result<String, ProjectError> {
        let project_root = self.project_root(project)?;
        let file = self.context_file(&project_root, path)?;
        read_text_file(&file).map_err(|error| ProjectError::io("read context file", error))
    }

    pub fn write_context(
        &self,
        project: &str,
        path: &str,
        expected: &str,
        content: &str,
    ) -> Result<(), ProjectError> {
        let _lock = lock_project_write()?;
        let root = self.project_root(project)?;
        let file = self.context_file(&root, path)?;
        let saved =
            read_text_file(&file).map_err(|error| ProjectError::io("read context file", error))?;
        if saved == content {
            return Ok(());
        }
        if saved != expected {
            return Err(ProjectError::new("contextChanged", "This context file has changed on disk. Review the current file before overwriting it."));
        }
        replace_text_file(&file, content)
            .map_err(|error| ProjectError::io("save context file", error))
    }

    pub(crate) fn context_documents(
        &self,
        project: &str,
        diagram_path: &str,
        paths: Vec<String>,
        reference_paths: Vec<String>,
    ) -> Result<Vec<ContextDocument>, ProjectError> {
        let root = self.project_root(project)?;
        let diagram = if is_likec4_config(Path::new(diagram_path)) {
            self.existing_entry(&root, diagram_path, EntryKind::File)?
        } else {
            self.diagram_file(project, diagram_path)?
        };
        let folder = diagram
            .parent()
            .ok_or_else(|| ProjectError::invalid_path("The diagram folder is unavailable."))?;
        let mut documents = Vec::new();
        let requested = paths
            .into_iter()
            .map(|path| (path, false))
            .chain(reference_paths.into_iter().map(|path| (path, true)));
        for (path, explicit_reference) in requested {
            let file = self.context_file(&root, &path)?;
            if !explicit_reference
                && !file
                    .parent()
                    .is_some_and(|parent| folder.starts_with(parent))
            {
                return Err(ProjectError::invalid_path(
                    "Context files must belong to the diagram folder or one of its parent folders.",
                ));
            }
            let path = relative_path(&root, &file)?;
            if documents
                .iter()
                .any(|entry: &ContextDocument| entry.path == path)
            {
                continue;
            }
            documents.push(ContextDocument {
                path,
                source: read_text_file(&file)
                    .map_err(|error| ProjectError::io("read context file", error))?,
            });
        }
        Ok(documents)
    }

    pub fn create_context(
        &self,
        project: &str,
        folder: &str,
        name: &str,
        content: Option<String>,
    ) -> Result<TreeNode, ProjectError> {
        if !is_markdown_path(Path::new(name)) {
            return Err(ProjectError::invalid_name(
                "Context filenames must end with .md or .markdown.",
            ));
        }
        let _lock = lock_project_write()?;
        let root = self.project_root(project)?;
        let mut config = self.read_diagram_config(&root)?;
        let entry = self.create_entry_locked(
            project,
            CreateEntryRequest {
                parent_path: folder.to_owned(),
                name: name.to_owned(),
                kind: EntryKind::File,
                content,
            },
        )?;
        let selection = config.context.entry(folder.to_owned()).or_default();
        if !selection.all_markdown && !selection.files.iter().any(|file| file == name) {
            selection.files.push(name.to_owned());
            if let Err(error) = self.write_diagram_config(&root, &config) {
                let _ = std::fs::remove_file(root.join(&entry.path));
                return Err(error);
            }
        }
        Ok(entry)
    }

    pub fn save_context_selection(
        &self,
        project: &str,
        folder: &str,
        mut selection: ContextSelection,
    ) -> Result<(), ProjectError> {
        let _lock = lock_project_write()?;
        let root = self.project_root(project)?;
        let folder = if folder.is_empty() {
            String::new()
        } else {
            relative_path(
                &root,
                &self.existing_entry(&root, folder, EntryKind::Folder)?,
            )?
        };
        for name in &selection.files {
            Self::validate_context_name(name)?;
        }
        selection.files.sort();
        selection.files.dedup();
        let mut config = self.read_diagram_config(&root)?;
        if selection == ContextSelection::default() {
            config.context.remove(&folder);
        } else {
            config.context.insert(folder, selection);
        }
        self.write_diagram_config(&root, &config)
    }

    fn validate_context_name(name: &str) -> Result<(), ProjectError> {
        validate_name(name, EntryKind::File)?;
        if !is_markdown_path(Path::new(name)) {
            return Err(ProjectError::invalid_name("Select a Markdown filename."));
        }
        Ok(())
    }

    fn context_file(&self, root: &Path, path: &str) -> Result<PathBuf, ProjectError> {
        let file = self.existing_entry(root, path, EntryKind::File)?;
        if !is_markdown_path(&file) {
            return Err(ProjectError::invalid_path(
                "Only Markdown files can be opened as context.",
            ));
        }
        Ok(file)
    }

    pub fn get_diagram_config(&self, project: &str) -> Result<ProjectDiagramConfig, ProjectError> {
        let project_root = self.project_root(project)?;
        self.read_diagram_config(&project_root)
    }

    pub fn save_project_diagram_defaults(
        &self,
        project: &str,
        defaults: DiagramConfigOverrides,
    ) -> Result<ProjectDiagramConfig, ProjectError> {
        let _lock = lock_project_write()?;
        defaults.validate().map_err(ProjectError::invalid_config)?;
        let project_root = self.project_root(project)?;
        let mut config = self.read_diagram_config(&project_root)?;
        config.defaults = defaults;
        self.write_diagram_config(&project_root, &config)?;
        Ok(config)
    }

    pub fn save_diagram_overrides(
        &self,
        project: &str,
        path: &str,
        overrides: DiagramConfigOverrides,
    ) -> Result<ProjectDiagramConfig, ProjectError> {
        let _lock = lock_project_write()?;
        overrides.validate().map_err(ProjectError::invalid_config)?;
        let project_root = self.project_root(project)?;
        let file = self.existing_entry(&project_root, path, EntryKind::File)?;
        validate_diagram_path(&file)?;
        let mut config = self.read_diagram_config(&project_root)?;
        if overrides.is_empty() {
            config.diagrams.remove(path);
        } else {
            config.diagrams.insert(path.to_owned(), overrides);
        }
        self.write_diagram_config(&project_root, &config)?;
        Ok(config)
    }

    pub fn create_entry(
        &self,
        project: &str,
        request: CreateEntryRequest,
    ) -> Result<TreeNode, ProjectError> {
        let _lock = lock_project_write()?;
        self.create_entry_locked(project, request)
    }

    fn create_entry_locked(
        &self,
        project: &str,
        request: CreateEntryRequest,
    ) -> Result<TreeNode, ProjectError> {
        validate_name(&request.name, request.kind)?;
        let project_root = self.project_root(project)?;
        if request.kind == EntryKind::File && is_likec4_config(Path::new(&request.name)) {
            return Err(ProjectError::invalid_name(
                "Create a LikeC4 model to add a model configuration.",
            ));
        }
        let parent = if request.parent_path.is_empty() {
            project_root.clone()
        } else {
            self.existing_entry(&project_root, &request.parent_path, EntryKind::Folder)?
        };
        if likec4::nearest_model(&project_root, &parent)?.is_some() {
            if request.kind == EntryKind::File && !is_likec4_source(Path::new(&request.name)) {
                return Err(ProjectError::invalid_path(
                    "Only LikeC4 sources and folders can be created inside a model.",
                ));
            }
            if matches!(request.name.as_str(), ".git" | "node_modules") {
                return Err(ProjectError::invalid_name(
                    "Choose a different name inside the model.",
                ));
            }
        }
        let path = parent.join(&request.name);
        ensure_parent_contained(&project_root, &parent)?;

        let mut identity = match request.kind {
            EntryKind::File if is_diagram_path(&path) => {
                Some((Identities::read(&project_root)?, DocumentType::Diagram))
            }
            EntryKind::File if is_drawing_path(&path) => {
                Some((Identities::read(&project_root)?, DocumentType::Drawing))
            }
            _ => None,
        };
        let result = match request.kind {
            EntryKind::File => create_file(&path, request.content.as_deref().unwrap_or_default()),
            EntryKind::Folder => create_directory(&path),
        };
        if let Err(error) = result {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                return Err(ProjectError::new(
                    "alreadyExists",
                    format!("An entry named \"{}\" already exists.", request.name),
                ));
            }
            return Err(ProjectError::io("create entry", error));
        }

        if let Some((entries, kind)) = &mut identity {
            if let Err(error) = entries.register_new(&project_root, &path, *kind) {
                let _ = std::fs::remove_file(&path);
                return Err(error);
            }
        }
        Ok(TreeNode {
            name: request.name,
            path: relative_path(&project_root, &path)?,
            kind: request.kind,
            children: Vec::new(),
        })
    }

    pub fn rename_entry(
        &self,
        project: &str,
        request: RenameEntryRequest,
    ) -> Result<String, ProjectError> {
        let _lock = lock_project_write()?;
        validate_name(&request.new_name, request.kind)?;
        let project_root = self.project_root(project)?;
        let source = self.existing_entry(&project_root, &request.path, request.kind)?;
        if request.kind == EntryKind::File
            && (!is_project_file(&source)
                || is_likec4_config(&source)
                || is_likec4_config(Path::new(&request.new_name))
                || is_likec4_source(&source) != is_likec4_source(Path::new(&request.new_name))
                || is_diagram_path(&source) != is_diagram_path(Path::new(&request.new_name))
                || is_drawing_path(&source) != is_drawing_path(Path::new(&request.new_name)))
        {
            return Err(ProjectError::invalid_name(
                "Keep the file type when renaming it.",
            ));
        }
        let mut config = self.read_diagram_config(&project_root)?;
        let mut identities = Identities::read(&project_root)?;
        let parent = source
            .parent()
            .ok_or_else(|| ProjectError::invalid_path("Cannot rename the project root."))?;
        let destination = parent.join(&request.new_name);
        ensure_parent_contained(&project_root, parent)?;
        if path_exists(&destination)
            .map_err(|error| ProjectError::io("inspect rename destination", error))?
        {
            return Err(ProjectError::new(
                "alreadyExists",
                format!("An entry named \"{}\" already exists.", request.new_name),
            ));
        }

        rename(&source, &destination).map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                ProjectError::new(
                    "alreadyExists",
                    format!("An entry named \"{}\" already exists.", request.new_name),
                )
            } else {
                ProjectError::io("rename entry", error)
            }
        })?;
        let destination_relative = relative_path(&project_root, &destination)?;
        if identities.remap(&request.path, Some(&destination_relative), request.kind) {
            identities.save(&project_root)?;
        }
        let changed = Self::remap_diagram_configs(
            &mut config,
            &request.path,
            &destination_relative,
            request.kind,
        );
        let context_changed = Self::remap_context(
            &mut config,
            &request.path,
            Some(&destination_relative),
            request.kind,
        );
        if changed || context_changed {
            self.write_diagram_config(&project_root, &config)?;
        }
        Ok(destination_relative)
    }

    pub fn move_entry_to_trash(
        &self,
        project: &str,
        path: &str,
        kind: EntryKind,
    ) -> Result<(), ProjectError> {
        let project_root = self.project_root(project)?;
        let _lock = lock_project_write()?;
        let entry = self.existing_entry(&project_root, path, kind)?;
        let mut config = self.read_diagram_config(&project_root)?;
        let mut identities = Identities::read(&project_root)?;
        match kind {
            EntryKind::File => {
                if !is_project_file(&entry) || is_likec4_config(&entry) {
                    return Err(ProjectError::invalid_path(
                        "Choose a project document or the entire model folder.",
                    ));
                }
                (self.move_entry_to_trash)(&entry)
                    .map_err(|error| ProjectError::io("move file to trash", error))
            }
            EntryKind::Folder => (self.move_entry_to_trash)(&entry)
                .map_err(|error| ProjectError::io("move folder to trash", error)),
        }?;
        if identities.remap(path, None, kind) {
            identities.save(&project_root)?;
        }
        let changed = Self::remove_diagram_configs(&mut config, path, kind);
        let context_changed = Self::remap_context(&mut config, path, None, kind);
        if changed || context_changed {
            self.write_diagram_config(&project_root, &config)?;
        }
        Ok(())
    }

    fn project_root(&self, project: &str) -> Result<PathBuf, ProjectError> {
        validate_name(project, EntryKind::Folder)?;
        let path = self.root.join(project);
        let project_type =
            entry_type(&path).map_err(|error| ProjectError::io("open project", error))?;
        if project_type != EntryType::Directory {
            return Err(ProjectError::invalid_path(
                "The selected project is not a real directory.",
            ));
        }
        let canonical_root = canonicalize(&self.root)
            .map_err(|error| ProjectError::io("resolve project root", error))?;
        let canonical_project =
            canonicalize(&path).map_err(|error| ProjectError::io("resolve project", error))?;
        if !canonical_project.starts_with(&canonical_root) {
            return Err(ProjectError::invalid_path(
                "The selected project escapes the project root.",
            ));
        }
        Ok(canonical_project)
    }

    fn existing_entry(
        &self,
        project_root: &Path,
        relative: &str,
        kind: EntryKind,
    ) -> Result<PathBuf, ProjectError> {
        let relative = validate_relative_path(relative)?;
        reject_symlink_components(project_root, &relative)?;
        let joined = project_root.join(relative);
        let actual_type =
            entry_type(&joined).map_err(|error| ProjectError::io("open project entry", error))?;
        if actual_type == EntryType::Symlink {
            return Err(ProjectError::invalid_path(
                "Symbolic links are not allowed.",
            ));
        }
        let type_matches = match kind {
            EntryKind::File => actual_type == EntryType::File,
            EntryKind::Folder => actual_type == EntryType::Directory,
        };
        if !type_matches {
            return Err(ProjectError::invalid_path("The entry type does not match."));
        }
        let canonical = canonicalize(&joined)
            .map_err(|error| ProjectError::io("resolve project entry", error))?;
        if !canonical.starts_with(project_root) || canonical == project_root {
            return Err(ProjectError::invalid_path(
                "The entry escapes the selected project.",
            ));
        }
        Ok(canonical)
    }

    fn read_tree(
        &self,
        project_root: &Path,
        directory: &Path,
    ) -> Result<Vec<TreeNode>, ProjectError> {
        let mut nodes = Vec::new();
        let entries = read_directory(directory)
            .map_err(|error| ProjectError::io("read project folder", error))?;
        for entry in entries {
            if entry.entry_type == EntryType::Symlink {
                return Err(ProjectError::invalid_path(format!(
                    "Symbolic links are not allowed: {}",
                    entry.path.display()
                )));
            }
            if entry.entry_type == EntryType::Directory {
                nodes.push(TreeNode {
                    name: entry.name,
                    path: relative_path(project_root, &entry.path)?,
                    kind: EntryKind::Folder,
                    children: self.read_tree(project_root, &entry.path)?,
                });
            } else if entry.entry_type == EntryType::File && is_project_file(&entry.path) {
                nodes.push(TreeNode {
                    name: entry.name,
                    path: relative_path(project_root, &entry.path)?,
                    kind: EntryKind::File,
                    children: Vec::new(),
                });
            }
        }
        nodes.sort_by(compare_nodes);
        Ok(nodes)
    }

    fn read_diagram_config(
        &self,
        project_root: &Path,
    ) -> Result<ProjectDiagramConfig, ProjectError> {
        let path = project_root.join(PROJECT_CONFIG_FILE);
        if !path_exists(&path).map_err(|error| ProjectError::io("inspect project config", error))? {
            return Ok(ProjectDiagramConfig::default());
        }
        let content = read_text_file(&path)
            .map_err(|error| ProjectError::io("read project config", error))?;
        let config: ProjectDiagramConfig = serde_json::from_str(&content).map_err(|error| {
            ProjectError::invalid_config(format!("Could not parse {PROJECT_CONFIG_FILE}: {error}"))
        })?;
        if config.version != 1 {
            return Err(ProjectError::invalid_config(format!(
                "Unsupported project config version {}.",
                config.version
            )));
        }
        config
            .defaults
            .validate()
            .map_err(ProjectError::invalid_config)?;
        for (path, overrides) in &config.diagrams {
            let path_buf = validate_relative_path(path)?;
            validate_diagram_path(&path_buf)?;
            overrides.validate().map_err(ProjectError::invalid_config)?;
        }
        for (folder, selection) in &config.context {
            if !folder.is_empty() {
                validate_relative_path(folder)?;
            }
            for name in &selection.files {
                Self::validate_context_name(name)?;
            }
        }
        Ok(config)
    }

    fn write_diagram_config(
        &self,
        project_root: &Path,
        config: &ProjectDiagramConfig,
    ) -> Result<(), ProjectError> {
        let content = serde_json::to_string_pretty(config)
            .map_err(|error| ProjectError::io("serialize project config", error))?;
        replace_text_file(
            &project_root.join(PROJECT_CONFIG_FILE),
            &format!("{content}\n"),
        )
        .map_err(|error| ProjectError::io("write project config", error))
    }

    fn remap_diagram_configs(
        config: &mut ProjectDiagramConfig,
        old_path: &str,
        new_path: &str,
        kind: EntryKind,
    ) -> bool {
        let old_prefix = format!("{old_path}/");
        let updates = config
            .diagrams
            .keys()
            .filter_map(|path| {
                if path == old_path {
                    Some((path.clone(), new_path.to_owned()))
                } else if kind == EntryKind::Folder && path.starts_with(&old_prefix) {
                    Some((
                        path.clone(),
                        format!("{new_path}/{}", &path[old_prefix.len()..]),
                    ))
                } else {
                    None
                }
            })
            .collect::<Vec<_>>();
        for (old, new) in &updates {
            if let Some(value) = config.diagrams.remove(old) {
                config.diagrams.insert(new.clone(), value);
            }
        }
        !updates.is_empty()
    }

    fn remap_context(
        config: &mut ProjectDiagramConfig,
        old: &str,
        new: Option<&str>,
        kind: EntryKind,
    ) -> bool {
        if kind == EntryKind::File {
            let (folder, name) = old.rsplit_once('/').unwrap_or(("", old));
            let Some(selection) = config.context.get_mut(folder) else {
                return false;
            };
            let Some(index) = selection.files.iter().position(|file| file == name) else {
                return false;
            };
            if let Some(new) = new {
                selection.files[index] = new.rsplit('/').next().unwrap_or(new).to_owned();
            } else {
                selection.files.remove(index);
            }
            return true;
        }

        let prefix = format!("{old}/");
        let folders: Vec<_> = config
            .context
            .keys()
            .filter(|folder| folder.as_str() == old || folder.starts_with(&prefix))
            .cloned()
            .collect();
        for folder in &folders {
            if let Some(selection) = config.context.remove(folder) {
                if let Some(new) = new {
                    config
                        .context
                        .insert(format!("{new}{}", &folder[old.len()..]), selection);
                }
            }
        }
        !folders.is_empty()
    }

    fn remove_diagram_configs(
        config: &mut ProjectDiagramConfig,
        path: &str,
        kind: EntryKind,
    ) -> bool {
        let prefix = format!("{path}/");
        let before = config.diagrams.len();
        config.diagrams.retain(|candidate, _| {
            candidate != path && !(kind == EntryKind::Folder && candidate.starts_with(&prefix))
        });
        before != config.diagrams.len()
    }
}
