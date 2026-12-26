'use client';
// Barrel for the admin UI kit — one component per file in this folder.
// Pages import from '@/components/ui'; add new primitives as their own
// file here and re-export them below. No page/section logic belongs here.
export { I } from './icons';
export { Modal } from './Modal';
export { Confirm } from './Confirm';
export { Toggle } from './Toggle';
export { Badge } from './Badge';
export { Empty } from './Empty';
export { Loading, Skeleton, PosterSkeleton, LoadError } from './Loading';
export { SaveBtn } from './SaveBtn';
export { toast, dismissToast, ToastHost } from './Toast';
export { useResource, invalidateResource, invalidateResources, prefetchResource } from './useResource';
export { useUrlTab, useUrlState } from './useUrlTab';
export { RecordModal } from './RecordModal';
export { saveTo } from './saveTo';
