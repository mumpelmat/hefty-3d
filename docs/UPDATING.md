# Updating Hefty

Hefty checks this repository's [releases](https://github.com/mumpelmat/hefty-3d/releases)
for new versions. How an update gets installed depends on how you installed
Hefty.

<a id="macos-windows"></a>
## macOS and Windows

The app downloads the update, checks its signature and installs it when you
choose **Install and Restart**. You can also download the newest `.dmg` or
`.exe` from the [latest release](https://github.com/mumpelmat/hefty-3d/releases/latest)
and install it over the old copy.

<a id="appimage"></a>
## Linux AppImage

The app replaces its own AppImage file when you choose **Install and
Restart**. That needs write access to the folder the AppImage is in. If the
update fails, download the new `.AppImage` from the
[latest release](https://github.com/mumpelmat/hefty-3d/releases/latest),
mark it executable (`chmod +x`) and use it in place of the old file.

<a id="deb-rpm"></a>
## Linux .deb and .rpm

The app installs the new package itself and asks for your password to do
so (through `pkexec`). If that is not possible, download the new `.deb` or
`.rpm` from the [latest release](https://github.com/mumpelmat/hefty-3d/releases/latest)
and install it:

```sh
sudo apt install ./Hefty_<version>_amd64.deb     # Debian, Ubuntu
sudo dnf install ./Hefty-<version>-1.x86_64.rpm  # Fedora
```

<a id="flatpak"></a><a id="arch"></a><a id="gentoo"></a>
## Flatpak, Arch and Gentoo

Hefty has no Flatpak, Arch or Gentoo packages of its own. The packages
for those systems belong to the original Hew and install Hew, not Hefty.
Use the AppImage, `.deb` or `.rpm` from the
[latest release](https://github.com/mumpelmat/hefty-3d/releases/latest).
