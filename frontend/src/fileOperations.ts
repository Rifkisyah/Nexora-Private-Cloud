import type { FileNode } from './api'
import { joinPath, permitted, validName } from './FolderPicker'

export function canTransferInto(folder: FileNode | null | undefined, path: string, files: FileNode[]) {
  return files.every((file) => permitted(folder, file.is_folder ? 'K' : 'C') &&
    joinPath(path, file.name) !== file.path && path !== file.path && !path.startsWith(file.path + '/'))
}

export function versionedPath(file: FileNode) {
  return file.etag && /^"[\x21\x23-\x7e]{1,200}"$/.test(file.etag)
    ? { path: file.path, source_etag: file.etag }
    : { path: file.path }
}

export function alternateName(name: string, isFolder: boolean, ordinal: number) {
  const dot = isFolder ? -1 : name.lastIndexOf('.')
  const extension = dot > 0 ? name.slice(dot) : ''
  const suffix = ` (${ordinal})`
  const stem = Array.from(extension ? name.slice(0, dot) : name)
  if (!validName('x' + suffix + extension)) return `Salinan${suffix}`
  while (!validName(stem.join('') + suffix + extension)) stem.pop()
  return stem.join('') + suffix + extension
}
