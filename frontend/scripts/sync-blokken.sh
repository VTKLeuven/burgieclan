#!/usr/bin/env bash
# Blokken (src/components/blokken) shows "Samen blokken" of the VTK app. Its drawings and the contract
# with vtk.be come from the repo vtk-app, letter for letter:
#
#   vtk-app/src/api/contract.ts          -> src/components/blokken/lib/vtkContract.ts
#   vtk-app/src/blokken/sprites.json     -> public/images/blokken/sprites.json
#   vtk-app/src/blokken/plans.json       -> public/images/blokken/plans.json
#   vtk-app/assets/blokken/*.png         -> public/images/blokken/
#
# Usage: scripts/sync-blokken.sh [--check]. Clone vtk-app next to burgieclan, or set VTK_APP_DIR.
# --check copies nothing and fails when something differs.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
app="${VTK_APP_DIR:-$here/../../vtk-app}"
if [ ! -f "$app/src/api/contract.ts" ]; then
    echo "vtk-app not found at $app (set VTK_APP_DIR)" >&2
    exit 1
fi

check=0
[ "${1:-}" = "--check" ] && check=1
differs=0

copy() {
    if [ "$check" = 1 ]; then
        if ! cmp -s "$1" "$2"; then
            echo "differs: ${2#"$here"/}" >&2
            differs=1
        fi
    else
        cp "$1" "$2"
    fi
}

mkdir -p "$here/public/images/blokken"
copy "$app/src/api/contract.ts" "$here/src/components/blokken/lib/vtkContract.ts"
copy "$app/src/blokken/sprites.json" "$here/public/images/blokken/sprites.json"
copy "$app/src/blokken/plans.json" "$here/public/images/blokken/plans.json"
for png in "$app"/assets/blokken/*.png; do
    copy "$png" "$here/public/images/blokken/$(basename "$png")"
done

if [ "$check" = 1 ]; then
    [ "$differs" = 0 ] && echo "Blokken matches vtk-app."
    exit "$differs"
fi
echo "Copied from $app. A new avatar also needs a line in src/components/blokken/lib/avatars.ts."
