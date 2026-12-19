const storageKey = "thunkloom:last-opened-project";

export function readRecentProject(): string | null {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function rememberRecentProject(projectName: string) {
  try {
    localStorage.setItem(storageKey, projectName);
  } catch {
    // The project remains available when the webview cannot save preferences.
  }
}
