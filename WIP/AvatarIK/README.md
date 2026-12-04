# Avatar V2 ( WIP ): mixamo upper body with arm IK

Parked work, not loaded by the client. The XR client is back to V1 ( glb looks in MeshModules, hands
on the grip pose ). This folder keeps the V2 state as it was when parked, to be resumed later.

## Contents
| File | Was | Role |
|---|---|---|
| `AvatarIK.js` | `SyncModulesViews/AvatarIK.js` | two bones arm IK and head rotation on a mixamo skeleton |
| `AvatarView.js` | `SyncModulesViews/AvatarView.js` | V1 AvatarView plus the IK hook ( `#solveBody` ) |
| `AvatarController.js` | `SyncModules_XRClient/AvatarController.js` | V2 looks: upper body on the chest part, no head look |
| `YbotUpperHandless.glb` | `SyncModules_XRClient/YbotUpperHandless.glb` | current body: Y Bot, legs, pelvis and hands removed |
| `tools/` | scratch scripts | glb editing ( node, gltf-transform bundle of `SyncModulesViews/libs` ) |

The imports are those of their original places: copy the files back there to run them.

History ( `refactor` branches, before the revert ):
- SyncModulesViews: `c95cd47` IK, `6de2221` elbow fixes, `b64aee8` fist wrist offset, `08dc3f3` fingerless palm offset, `9fdd8ac` handless ( current ).
- SyncModules_XRClient: `a1e2d58` V2 ( `YbotUpper.glb` ), `522875e` hands closed on the controllers ( `YbotHolding.glb` ), `c0a075b` fingerless ( `YbotUpperFingerless.glb` ), `d159f75` handless ( current ). The older glbs are in those commits.

## Design
Nothing new on the network: `AvatarModule` already syncs the head and hands poses ( `updatePose` ),
each client poses its own copy of the skeleton in the view.

- **Body**: the chest look is the upper body glb, under the chest part ( head position, head yaw only ).
Look transform `translation [ 0, -1.68, 0.08 ]`, `rotation [ 0, 1, 0, 0 ]`: mixamo faces +z, turned to
face -z, eyes ( 1.68 m high, 8 cm in front of the head bone ) at the part origin. No head look: the
skeleton has its own head.
- **Trigger**: `AvatarView` listens to `updatePose` ( and setParts / setTracked / setHidden ). If the
chest part view holds the bones `Head`, `LeftArm`, `LeftForeArm`, `LeftHand` and the right ones ( name
ends: GLTFLoader drops the `:` of `mixamorig:` ), it calls `AvatarIK.solve`. The AvatarIK is found again
when the chest look changes ( `attached` ).
- **Rest**: every solve starts from the bind pose of the glb ( rest rotations kept at `find` ): no drift.
- **Head**: head bone world rotation = head part rotation × rest head rotation in chest space. Own
avatar ( head hidden locally ): the head bone is scaled to 1e-3, the head vertices collapse into the neck.
- **Arms**: two bones IK, upper arm and forearm, shoulder to wrist target.
  - wrist target = grip pose position + grip rotation × wrist offset ( `ARMS.wrist`, grip space );
  - elbow: law of cosines, in the plane of the shoulder, the target and a pole;
  - pole: the elbow direction of a reference arm pose ( hand raised forward and outward, elbow down ),
  turned by the smallest rotation from the reference direction to the arm direction. Continuous
  everywhere except opposite the reference ( hand behind the lower back, other side ): a fixed pole flips
  the elbow when the arm points along it, which happened with relaxed arms ( 38 cm jump );
  - soft reach: in the last 8 % of the arm length the reach is eased ( exponential ), no snap when the
  arm straightens; the wrist stops short of far targets;
  - bones turned by the smallest rotation ( no hinge constraint, the forearm twist is not controlled );
  - hand bone rotation = grip rotation × `hold` × rest hand rotation in chest space. `hold` maps the
  T-pose hand ( palm down ) to a hand holding a controller with the identity grip pose: arm forward,
  palm inward, thumb up the handle, knuckles toward -y grip;
  - hand not tracked: target 50 cm below the shoulder, arm hanging.
- **Grip**: `XRInputListener` gives `leftGrip` / `rightGrip` ( kept in V1 ). The controller models
( Pico, WebXR input profiles ) are in grip space: handle along z, thumbstick at about ( -1, 1.7, -3.5 ) cm,
trigger at ( -0.5, -1.7, -2.5 ) cm.

## Glb work
Sources: mixamo X Bot and Y Bot ( `Xbot.glb`, `Ybot.glb`, untracked in the client folder, and a Y Bot
edited by hand, `Ybot (2).glb` ).
- `tools/cutlegs.mjs`: removes the leg and pelvis triangles ( the pieces are rigid, weighted to one bone:
legs, then Hips below a height per mesh ), the unused vertices and the animations. Made `XbotUpper.glb`
and a first `YbotUpper.glb`.
- `tools/cutbones.mjs`: removes the leg bones no vertex uses ( skin joints, inverse bind matrices,
JOINTS_0 remapped, nodes, animation channels ). Made `YbotUpper.glb` from `Ybot (2).glb`, 65 -> 55 bones;
checked with a bent pose rendered identically before and after.
- `tools/bakepose.mjs` + `tools/hold-pose.json`: finger rotations baked in the nodes ( inverse bind
matrices unchanged: the mesh loads posed ). Made `YbotHolding.glb`: middle, ring, pinky curled
( 55 to 85° per joint, about local +X ), thumb on the thumbstick and index on the trigger ( angles from a
search on the fingertip positions ). Fist center within 1.5 cm of the handle axis.
- `YbotUpperHandless.glb` ( current ): hands removed, the controller models stand for the hands, 15 bones.
Made in `d159f75`, not with these tools.

`ARMS.wrist` ( current ): `( ∓0.024, 0.115, 0 )`: the wrist where it is for a fist closed around the
handle ( the handle across the middle phalanges ), 11.5 cm from the grip origin.

## Checked ( browser, simulated poses, no headset )
- wrist on target when reachable, hand orientation as designed ( fingers along -y grip, thumb up the handle );
- elbow continuity: sweeps in 0.6 cm steps ( across the body, low to overhead, front to back, to full
reach, through the old flip direction ): at most 1 cm and 2.3° per step; 40 random paths: large moves only
within 20° of the singular direction;
- elbows in 7 common poses: relaxed back, holding down and back, forward / side / across down, overhead
and at the face out and forward;
- late joiners ( TUI ) see the posed body, own head collapsed, no console error.

## Open
- tune in a headset: `ARMS.wrist`, the reference pose, `ARMS.rest`, eye height;
- the body follows the eye position: looking down moves the body; a neck pivot needs `AvatarModule.chestPose`;
- forearm twist ( hinge constraint ), finger animation from the trigger / grip values;
- clients without the IK show the body in T-pose;
- body size ( 1.8 m, 0.55 m arms ) not scaled to the user.

## Resume
1. copy `AvatarIK.js` and `AvatarView.js` to SyncModulesViews, commit, bump in the clients;
2. copy `AvatarController.js` and `YbotUpperHandless.glb` to the XR client root.
