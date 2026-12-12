export type InterfaceFont = "mixed" | "mono";

const storageKey = "interface-font";

export function readInterfaceFont(): InterfaceFont {
  try {
    return localStorage.getItem(storageKey) === "mono" ? "mono" : "mixed";
  } catch {
    return "mixed";
  }
}

export function applyInterfaceFont(font: InterfaceFont) {
  document.documentElement.dataset.interfaceFont = font;
}

export function saveInterfaceFont(font: InterfaceFont) {
  applyInterfaceFont(font);
  try {
    localStorage.setItem(storageKey, font);
  } catch {
    // The preference still applies for this session.
  }
}
