/* STREAMX brand — wordmark only (owner v1.0.10).
   The separate S symbol beside STREAMX read as a second logo
   ("AS/Ace logo"), so it is removed from every surface: nav,
   footer, login, hero kicker, poster and player watermarks.
   Only the STREAMX wordmark (Wordmark A — Archivo 900 italic,
   full brand gradient, no pill, preview §2.3/§21) remains.
   The favicon keeps the S mark: a browser tab icon cannot
   carry a readable wordmark. */
export function Logo({ className = '', style }) {
  return (
    <span className={`sx-logo ${className}`} style={style}>
      <span className="logo">STREAMX</span>
    </span>
  );
}
