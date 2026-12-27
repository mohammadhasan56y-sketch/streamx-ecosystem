'use client';

// Preview badge: .badge + .b-green/.b-red/.b-amber/.b-blue/.b-violet/.b-cyan/.b-orange/.b-grey
export function Badge({ tone = 'grey', children }) { return <span className={`badge b-${tone}`}>{children}</span>; }
