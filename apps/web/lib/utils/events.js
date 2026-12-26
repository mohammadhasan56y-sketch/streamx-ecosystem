// Toast bus — Shell listens for 'sx-toast' and shows the message.
export function toast(message) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sx-toast', { detail: String(message) }));
  }
}

// Open the Request Title popup (owned by Shell) directly, optionally prefilled.
export function openRequest(prefill = {}) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sx-request', { detail: prefill }));
  }
}
