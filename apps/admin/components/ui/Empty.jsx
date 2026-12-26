'use client';

export function Empty({ text, action }) {
  return <div className="empty">{text}{action ? <div>{action}</div> : null}</div>;
}
