# Missing login-gated animation slots

The account-gated Mixamo source was not used. Publicly downloadable clips are wired for cover/crouch, reload, and pistol motion.

| Optional login-gated slot | Exact filename | Required clip |
|---|---|---|
| Cover enter | `public/assets/characters/cover-enter.glb` | A humanoid cover-entry transition on the `Rig` skeleton |
| Cover peek | `public/assets/characters/cover-peek.glb` | A humanoid cover peek/lean clip on the `Rig` skeleton |
| Dedicated reload | `public/assets/characters/reload.glb` | A dedicated non-looping reload clip on the `Rig` skeleton |

The current public `animated_base.glb` already supplies:

- `Rig|Crouch_Idle_Loop`
- `Rig|Crouch_Fwd_Loop`
- `Rig|Pistol_Aim_Up`
- `Rig|Pistol_Aim_Down`
- `Rig|Pistol_Reload`
- `Rig|Pistol_Shoot`

No placeholder animation is used for these public clips.

## Actually wired clips

| Asset | Actual clip names |
|---|---|
| `cc0_hero.glb` | `idle`, `walk`, `run`, `jump`, `fall`, `death` |
| `animated_platformer.glb` | `CharacterArmature\|Idle`, `CharacterArmature\|Walk`, `CharacterArmature\|Run`, `CharacterArmature\|Jump`, `CharacterArmature\|Jump_Land`, `CharacterArmature\|Duck`, `CharacterArmature\|Idle_Gun`, `CharacterArmature\|Idle_Shoot`, `CharacterArmature\|HitReact`, `CharacterArmature\|Death` |
| `character_animated.glb` | `Attacking_Idle`, `Walk`, `Run`, `Roll`, `RecieveHit`, `Dagger_Attack`, `Death` |
| `animated_base.glb` | `Rig\|Crouch_Idle_Loop`, `Rig\|Crouch_Fwd_Loop`, `Rig\|Pistol_Aim_Up`, `Rig\|Pistol_Aim_Down`, `Rig\|Pistol_Reload`, `Rig\|Pistol_Shoot`, `Rig\|Sprint_Loop`, `Rig\|Death01` |
| `swat.glb` (CC0) | `CharacterArmature\|Death`, `CharacterArmature\|Gun_Shoot`, `CharacterArmature\|HitRecieve`, `CharacterArmature\|HitRecieve_2`, `CharacterArmature\|Idle`, `CharacterArmature\|Idle_Gun`, `CharacterArmature\|Idle_Gun_Pointing`, `CharacterArmature\|Idle_Gun_Shoot`, `CharacterArmature\|Run`, `CharacterArmature\|Run_Shoot`, `CharacterArmature\|Walk` |
| `character_soldier.glb` (CC0) | `CharacterArmature\|Death`, `CharacterArmature\|Duck`, `CharacterArmature\|HitReact`, `CharacterArmature\|Idle`, `CharacterArmature\|Idle_Shoot`, `CharacterArmature\|Jump`, `CharacterArmature\|Jump_Idle`, `CharacterArmature\|Jump_Land`, `CharacterArmature\|Run`, `CharacterArmature\|Run_Gun` |
| `animated_woman.glb` (CC0) | `Armature\|Death`, `Armature\|Idle`, `Armature\|Jump`, `Armature\|Jump2`, `Armature\|PickUp`, `Armature\|Punch`, `Armature\|Running`, `Armature\|SitIdle`, `Armature\|Sitting`, `Armature\|Walking` |
| `animated_human.glb` (CC0) | `Human Armature\|ArmatureAction.002`, `Human Armature\|Death`, `Human Armature\|Idle`, `Human Armature\|Jump`, `Human Armature\|Punch`, `Human Armature\|Run`, `Human Armature\|Walk`, `Human Armature\|Working` |

The lobby switcher and player loadout use the five playable rigs (`animated_base`, `swat`, `character_soldier`, `animated_woman`, and `animated_human`). The player uses `animated_base.glb` for cover/crouch/reload by default; available clips from selected rigs are matched by animation aliases. The SWAT rig does not include dedicated crouch or jump clips, and the newly added variants do not include a dedicated reload clip. No additional source required login; the optional Mixamo cover-enter/peek/reload clips listed above remain unavailable without an account.
