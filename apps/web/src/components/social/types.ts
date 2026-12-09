export interface UserCard { id: string; username: string; displayName: string; avatarUrl: string | null; level: number; online: boolean | null; lastSeenAt: string | null }
export interface Requests { incoming: { id: string; createdAt: string; user: UserCard }[]; outgoing: { id: string; createdAt: string; user: UserCard }[] }
