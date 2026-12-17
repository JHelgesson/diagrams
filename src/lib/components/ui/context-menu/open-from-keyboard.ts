export function openContextMenuFromKeyboard(event: KeyboardEvent & { currentTarget: HTMLElement }) {
  if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
  event.preventDefault();
  const bounds = event.currentTarget.getBoundingClientRect();
  event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: bounds.left + Math.min(20, bounds.width / 2),
    clientY: bounds.bottom,
    button: 2,
  }));
}
