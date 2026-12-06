import type { Metadata } from 'next';
import HallView from '@/components/arcade/HallView';

export const metadata: Metadata = { title: 'Profile & achievements — Arcadia', description: 'Your level, medals, achievements and records — stored on this device.' };

export default function HallPage() {
  return <HallView />;
}
