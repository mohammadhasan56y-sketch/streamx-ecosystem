export function EmptyState({ title, body, children }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {children && <div className="row-btns">{children}</div>}
    </div>
  );
}
