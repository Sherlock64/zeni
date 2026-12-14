import { useEffect, useState } from "react";

export function useAttachmentUrl(bytes: ArrayBuffer | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) return;
    const next = URL.createObjectURL(new Blob([bytes]));
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
      setUrl(null);
    };
  }, [bytes]);
  return url;
}
