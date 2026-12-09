import { useState } from 'react';
import { Mountain } from 'lucide-react';

interface SceneryImageProps {
  src?: string | null;
  alt: string;
  label?: string;
  className?: string;
}

export function SceneryImage({ src, alt, label, className = '' }: SceneryImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#ECEEF2] via-[#F5F5F7] to-[#E6E9EF] text-[#6E6E73] select-none ${className}`}
        aria-label={alt}
      >
        <Mountain className="w-6 h-6 stroke-[1.5] text-[#86868B] mb-1.5" />
        <span className="text-xs font-medium tracking-wide text-[#6E6E73] px-3 text-center truncate max-w-full">
          {label || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
