import { requirePageSession } from '@/lib/auth';
import { Shell } from '@/components/shell';
export const dynamic = 'force-dynamic';
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) { const user = await requirePageSession(); return <Shell email={user.sub!}>{children}</Shell>; }
