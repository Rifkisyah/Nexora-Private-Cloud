export type FileKind = 'folder' | 'document' | 'image' | 'sheet'

export type DemoFile = {
  id: string
  name: string
  kind: FileKind
  updated: string
  size: string
  favorite?: boolean
  shared?: boolean
  trashed?: boolean
  parent?: string
}

export const demoFiles: DemoFile[] = [
  { id: 'projects', name: 'Proyek Studio', kind: 'folder', updated: 'Hari ini', size: '3 item', favorite: true },
  { id: 'brief', name: 'Brief Desain.pdf', kind: 'document', updated: 'Hari ini', size: '2,4 MB', favorite: true, shared: true },
  { id: 'photos', name: 'Foto & Aset', kind: 'folder', updated: 'Kemarin', size: '1 item' },
  { id: 'budget', name: 'Anggaran 2026.xlsx', kind: 'sheet', updated: 'Kemarin', size: '380 KB', shared: true },
  { id: 'moodboard', name: 'Moodboard.png', kind: 'image', updated: '10 Des 2026', size: '4,8 MB' },
  { id: 'old', name: 'Catatan Lama.pdf', kind: 'document', updated: '9 Des 2026', size: '260 KB', trashed: true },
  { id: 'research', name: 'Riset Pengguna.pdf', kind: 'document', updated: 'Kemarin', size: '750 KB', parent: 'projects' },
  { id: 'notes', name: 'Catatan Sprint.txt', kind: 'document', updated: '10 Des 2026', size: '6 KB', parent: 'projects' },
  { id: 'plan', name: 'Rencana Proyek.xlsx', kind: 'sheet', updated: '9 Des 2026', size: '95 KB', parent: 'projects' },
  { id: 'cover', name: 'Sampul.png', kind: 'image', updated: 'Kemarin', size: '1,2 MB', parent: 'photos' },
]

export const demoQuota = { used: 24.8, total: 100 }
