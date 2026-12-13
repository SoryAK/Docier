# Install Docier on Windows

Docier runs on your computer. Your career stays in a file on this computer, not on a website.

You need Windows 10 or 11, 64-bit. You don't need an administrator account.

## Install

1. Download `Docier_<version>_x64-setup.exe` from the release you were sent.
2. Open it. Windows may say **Windows protected your PC**. Docier isn't signed with a certificate yet, so Windows doesn't recognise it. Click **More info**, then **Run anyway**.
3. Follow the installer. It installs for your account only and adds Docier to the Start menu.
4. If your computer doesn't have Microsoft Edge WebView2, the installer downloads it. Docier draws its window with it. Most Windows 10 and 11 computers already have it.

Open Docier from the Start menu. The first run walks you through your profile.

## Where your career is kept

Everything you add is in `%APPDATA%\Docier`. Paste that into the File Explorer address bar to open it.

- `docier.sqlite` is your career.
- `uploads` holds the files you added.
- `server.log` records Docier's last start. Send it with a bug report if Docier won't open.

Download a backup from Docier now and then, and before you uninstall. Click **Backup** in the status bar. Protecting it with a password is on by default. A protected backup ends in `.docier` and opens only in Docier, so the file is safe to keep on a USB stick or send to yourself. Docier can't recover that password, so keep it somewhere you won't lose it. To bring a backup back, choose **Restore backup** from your account menu, or **Already use Docier? Restore a backup** on first run's first screen. Double-clicking a `.docier` file opens it in Docier's restore window, ready for its password.

## Close and reopen

Close the window to quit. Docier stops everything it started. If you open Docier while it is already open, it brings the open window forward.

## Update

Install the new version over the old one. Your career stays where it is.

## Uninstall

Open **Settings → Apps → Installed apps**, find Docier, and choose **Uninstall**. Uninstalling leaves your career in `%APPDATA%\Docier`, so you can reinstall later and pick up where you left off.

The uninstaller also offers to delete application data. That is the window's own storage in `%LOCALAPPDATA%\app.docier.desktop`: screen preferences and Canvas saves, which can hold career text. Leave it unticked to keep your Canvas saves.

To remove everything, tick **delete application data** when uninstalling, then delete `%APPDATA%\Docier`. If you already uninstalled without ticking it, delete `%LOCALAPPDATA%\app.docier.desktop` too.

## If Docier won't open

- **"Another program is using port 47321"**: Docier needs that port on this computer. Close the other program, or restart the computer, and open Docier again.
- **"The local server stopped" or "did not start"**: open `%APPDATA%\Docier\server.log` and send it with your report.
