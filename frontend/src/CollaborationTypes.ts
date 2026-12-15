export const COLLAB = '/collaboration'
export const teamKinds = {
  business: 'Bisnis', project: 'Proyek', study: 'Tugas kelompok', community: 'Komunitas',
}
export type TeamKind = keyof typeof teamKinds
export const roles = {
  invited: 'Diundang', member: 'Anggota', moderator: 'Moderator', admin: 'Admin', owner: 'Pemilik',
}
export type Role = keyof typeof roles
export type Team = {
  id: string; name: string; description: string; kind: TeamKind | 'general'
  role: Role; member_count: number; room: string | null
}
export type Member = { id: string; user_id: string; name: string; role: Role; local_user: boolean }
export type TeamDetails = Team & { members: Member[] }
export type Person = { id: string; name: string }
export type Room = { id: string; name: string; kind: number; unread: number }
export type Message = { id: number; message: string; author: string; timestamp: number; own: boolean; system: boolean; file_id: number | null }
export type Board = { id: number; title: string }
export type Card = { id: number; title: string; description: string; due: string; assignees: string[] }
export type Stack = { id: number; title: string; cards: Card[] }
export type FeedItem = { id: number; title: string; detail: string; time: string; app: string }

export const teamRoute = (team: string) => COLLAB + '/teams/' + encodeURIComponent(team)
export const roomRoute = (room: string) => COLLAB + '/rooms/' + encodeURIComponent(room) + '/messages'
export const roomHref = (room: string) => '/index.php/call/' + encodeURIComponent(room)
export const queryLink = (route: string, key: string, value: string) => route + '?' + new URLSearchParams({ [key]: value })
