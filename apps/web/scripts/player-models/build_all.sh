#!/bin/bash
# Rebuilds the four player models into apps/web/public/models/players/.
#
# Needs: Blender 4.2+ with the MPFB 2 extension installed, and the CC0 "MakeHuman system assets" pack unzipped into
# MPFB's user data folder (<blender user resources>/mpfb/data). Set BLENDER to the Blender binary and, if you use a
# separate Blender config for this, BLENDER_USER_RESOURCES to it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../public/models/players"
blender="${BLENDER:-blender}"
mkdir -p "$out"
run() { "$blender" -b --python "$here/build.py" -- "$out/$1.glb" "${@:2}"; }
#   file      skin                   hair    african asian caucasian muscle height weight
run player-1 young_african_male      short02 0.9     0.05  0.05      0.65   0.55   0.5
run player-2 young_asian_male        short04 0.05    0.9   0.05      0.6    0.5    0.48
run player-3 young_caucasian_male    short01 0.05    0.05  0.9       0.62   0.58   0.52
run player-4 young_asian_male        short03 0.25    0.45  0.3       0.58   0.52   0.5
