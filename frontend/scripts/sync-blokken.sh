#!/usr/bin/env bash
# Blokken (src/components/blokken) shows "Samen blokken" of the VTK app. Its drawings and the contract
# with vtk.be come from the repo vtk-app, letter for letter:
#
#   vtk-app/src/api/contract.ts          -> src/components/blokken/lib/vtkContract.ts
#   vtk-app/src/blokken/sprites.json     -> public/images/blokken/sprites.json
#   vtk-app/src/blokken/plans.json       -> public/images/blokken/plans.json
#   vtk-app/src/blokken/feest.json       -> public/images/blokken/feest.json   (VTK days on the island)
#   vtk-app/src/blokken/podium.json      -> public/images/blokken/podium.json  (the podium of the posts)
#   vtk-app/src/blokken/status.json      -> public/images/blokken/status.json  (the status round an avatar)
#   vtk-app/assets/blokken/*.png         -> public/images/blokken/
#   vtk-app/src/avatar/{voxel,png,render,drawing}.ts -> src/components/blokken/lib/avatar/
#                                           (your figure and your drawing; only the import of the
#                                           contract is rewritten, to ../vtkContract)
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

# A source file of the app, with its import of the contract pointing at the copy here.
copy_ts() {
    local rewritten
    rewritten="$(mktemp)"
    sed "s#'\.\./api/contract'#'../vtkContract'#" "$1" > "$rewritten"
    copy "$rewritten" "$2"
    rm -f "$rewritten"
}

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
copy "$app/src/blokken/feest.json" "$here/public/images/blokken/feest.json"
copy "$app/src/blokken/podium.json" "$here/public/images/blokken/podium.json"
copy "$app/src/blokken/status.json" "$here/public/images/blokken/status.json"
mkdir -p "$here/src/components/blokken/lib/avatar"
for ts in voxel png render drawing; do
    copy_ts "$app/src/avatar/$ts.ts" "$here/src/components/blokken/lib/avatar/$ts.ts"
done
for png in "$app"/assets/blokken/*.png; do
    copy "$png" "$here/public/images/blokken/$(basename "$png")"
done

if [ "$check" = 1 ]; then
    [ "$differs" = 0 ] && echo "Blokken matches vtk-app."
    exit "$differs"
fi
echo "Copied from $app. A new avatar also needs a line in src/components/blokken/lib/avatars.ts."
