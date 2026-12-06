'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// The old profile page now lives at /hall-of-fame.
export default function LegacyProfile() {
  const router = useRouter();
  useEffect(() => { router.replace('/hall-of-fame'); }, [router]);
  return null;
}
