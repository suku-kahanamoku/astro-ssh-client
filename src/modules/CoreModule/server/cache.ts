// Share pending work and start the TTL on success. Never retain failed reads.
export function cached<T>(load: () => Promise<T>, ttl: number) {
  let value: T | undefined;
  let pending: Promise<T> | undefined,
    expires = 0;
  function clear() {
    value = undefined;
    pending = undefined;
    expires = 0;
  }
  function read() {
    if (!pending || Date.now() >= expires) {
      value = undefined;
      const next = load();
      pending = next;
      expires = Infinity;
      void next.then(
        (result) => {
          if (pending === next) {
            value = result;
            expires = Date.now() + ttl;
          }
        },
        () => {
          if (pending === next) clear();
        },
      );
    }
    return pending;
  }
  return {
    read,
    clear,
    peek: () => (Date.now() < expires ? value : undefined),
  };
}
