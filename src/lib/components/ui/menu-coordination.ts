import { onDestroy } from "svelte";

let closeActiveMenu: (() => void) | undefined;

export function coordinateMenu(close: () => void, notify: (open: boolean) => void) {
  function release() {
    if (closeActiveMenu === close) closeActiveMenu = undefined;
  }
  onDestroy(release);

  return (open: boolean) => {
    if (open) {
      // Another trigger can receive a right-click while a menu is open.
      const previous = closeActiveMenu;
      closeActiveMenu = close;
      if (previous !== close) previous?.();
    } else {
      release();
    }
    notify(open);
  };
}
