// Backend-first event notifications (no localStorage or Vite mock store).

export function notifyCatalogUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dovi-catalog-updated'));
  }
}
