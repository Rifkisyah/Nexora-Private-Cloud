import { Camera, KeyRound, Mail } from 'lucide-react'

export function ProfileSettings() {
  return <div className="action-bar" aria-label="Edit akun Nextcloud">
    <a className="button" href="/index.php/settings/user" target="_blank" rel="noreferrer"><Camera size={18} /> Ubah foto profil</a>
    <a className="button" href="/index.php/settings/user#email" target="_blank" rel="noreferrer"><Mail size={18} /> Ubah email</a>
    <a className="button" href="/index.php/settings/user/security" target="_blank" rel="noreferrer"><KeyRound size={18} /> Ubah kata sandi</a>
  </div>
}
