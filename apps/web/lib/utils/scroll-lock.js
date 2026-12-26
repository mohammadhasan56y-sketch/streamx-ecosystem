/* Ref-counted body scroll lock for stacked popups (detail ->
   download/trailer/share/player, search -> request). Each popup
   used to add/remove .no-scroll itself, so closing the inner
   popup unlocked the page behind the still-open outer popup and
   the background scrolled under it. Lock on open, unlock on
   close; the class only comes off when the last popup closes. */
let count = 0;

export function lockScroll() {
  count += 1;
  document.body.classList.add('no-scroll');
}

export function unlockScroll() {
  count = Math.max(0, count - 1);
  if (count === 0) document.body.classList.remove('no-scroll');
}
