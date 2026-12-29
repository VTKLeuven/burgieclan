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
#   vtk-app/src/blokken/vuurwerk.ts      -> src/components/blokken/lib/vuurwerk.ts  (what hangs in the sky
#                                           on New Year's Eve, second by second)
#   vtk-app/src/avatar/{voxel,png,photo,render,drawing,mini}.ts -> src/components/blokken/lib/avatar/
#                                           (your figure, your drawing and your figure walking on
#                                           the island)
#   vtk-app/src/blokken/{boeket.json,boeket.ts,muur.ts} -> src/components/blokken/lib/
#                                           (where every flower of your bouquet goes, and the wall
#                                           of a group as a picture)
#   vtk-app/src/avatar/stukken/*.ts      -> src/components/blokken/lib/avatar/stukken/
#                                           (the pieces of the figure per part, with their names and
#                                           prices; a file the app no longer has is removed here)
#   vtk-app/src/blokken/wrapped/*        -> src/components/blokken/lib/wrapped/
#                                           (Blok Wrapped: the story, its motion, the image and the video)
#
# In every copied .ts file only three imports are rewritten: the contract (../api/contract becomes
# ../vtkContract), the street sprites (../blokken/sprites becomes ../sprites, where `StreetSprite`
# is the same type), and in wrapped/ the figure code (../../avatar/ becomes ../avatar/). lib/avatar/catalog.ts is not copied: it is ported by hand, because its names sit
# behind `perLanguage`. When the app's catalog.ts reads the names of a new file in stukken/, add it there.
#
# Usage: scripts/sync-blokken.sh [--check]. Clone vtk-app next to burgieclan, or set VTK_APP_DIR.
# --check copies nothing and fails when something differs, or when stukken/ here has a file the app
# no longer has.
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

# A source file of the app, with its imports of the contract and of the street sprites pointing at
# the files here. The same rewrite one folder deeper (stukken/ imports ../../api/contract).
copy_ts() {
    local rewritten
    rewritten="$(mktemp)"
    sed -e "s#'\(\(\.\./\)\{1,\}\)api/contract'#'\1vtkContract'#" \
        -e "s#'\(\(\.\./\)\{1,\}\)blokken/sprites'#'\1sprites'#" "$1" > "$rewritten"
    # wrapped/ sits one folder less deep here than in the app (src/blokken/wrapped).
    case "$1" in
        */wrapped/*) sed -i.bak -e "s#'\.\./\.\./vtkContract'#'../vtkContract'#" -e "s#'\.\./\.\./avatar/#'../avatar/#" "$rewritten" && rm -f "$rewritten.bak" ;;
    esac
    copy "$rewritten" "$2"
    rm -f "$rewritten"
}

# The same for a file of src/blokken, which lands one folder higher here, next to the contract.
copy_lib() {
    local rewritten
    rewritten="$(mktemp)"
    sed -e "s#'\.\./api/contract'#'./vtkContract'#" \
        -e "s#'\.\./i18n'#'./lang'#" \
        -e "s#'\.\./avatar/#'./avatar/#" "$1" > "$rewritten"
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
copy "$app/src/blokken/vuurwerk.ts" "$here/src/components/blokken/lib/vuurwerk.ts"
mkdir -p "$here/src/components/blokken/lib/avatar"
for ts in voxel png photo render drawing mini; do
    copy_ts "$app/src/avatar/$ts.ts" "$here/src/components/blokken/lib/avatar/$ts.ts"
done
copy "$app/src/blokken/boeket.json" "$here/src/components/blokken/lib/boeket.json"
for ts in boeket muur; do
    copy_lib "$app/src/blokken/$ts.ts" "$here/src/components/blokken/lib/$ts.ts"
done
pieces="$here/src/components/blokken/lib/avatar/stukken"
mkdir -p "$pieces"
for ts in "$app"/src/avatar/stukken/*.ts; do
    copy_ts "$ts" "$pieces/$(basename "$ts")"
done
# A piece file the app dropped or renamed would otherwise stay here, and still build.
for ts in "$pieces"/*.ts; do
    [ -e "$ts" ] || continue
    [ -f "$app/src/avatar/stukken/$(basename "$ts")" ] && continue
    if [ "$check" = 1 ]; then
        echo "not in vtk-app: ${ts#"$here"/}" >&2
        differs=1
    else
        rm "$ts"
    fi
done
wrapped="$here/src/components/blokken/lib/wrapped"
mkdir -p "$wrapped"
for ts in "$app"/src/blokken/wrapped/*.ts; do
    copy_ts "$ts" "$wrapped/$(basename "$ts")"
done
copy "$app/src/blokken/wrapped/letters.json" "$wrapped/letters.json"
for png in "$app"/assets/blokken/*.png; do
    copy "$png" "$here/public/images/blokken/$(basename "$png")"
done

if [ "$check" = 1 ]; then
    [ "$differs" = 0 ] && echo "Blokken matches vtk-app."
    exit "$differs"
fi
echo "Copied from $app. A new avatar also needs a line in src/components/blokken/lib/avatars.ts."
