// Removed Vite mock store sync; all admin data is fetched directly from the backend API.
export async function fetchSharedDbOnce(): Promise<null> {
  return null;
}

export function invalidateSharedDbCache(): void {
  // no-op
}
