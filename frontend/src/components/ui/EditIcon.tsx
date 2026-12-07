import { Pencil } from 'lucide-react';

export function EditIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return <Pencil aria-hidden="true" className={`shrink-0 text-primary ${className}`} />;
}
