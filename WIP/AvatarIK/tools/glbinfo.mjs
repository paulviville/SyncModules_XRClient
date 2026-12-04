/// Prints the extensions, meshes, skins, nodes, animations and materials of a glb.
/// node glbinfo.mjs <file.glb>
import fs from "fs";
const b = fs.readFileSync(process.argv[2]); const len = b.readUInt32LE(12);
const j = JSON.parse(b.slice(20, 20 + len).toString());
console.log("ext", j.extensionsUsed, "req", j.extensionsRequired);
console.log("meshes", j.meshes.map(m => ({ n: m.name, prims: m.primitives.map(p => ({ attrs: Object.keys(p.attributes), mode: p.mode, mat: p.material, targets: p.targets?.length })) })));
console.log("skins", j.skins?.map(s => ({ n: s.name, joints: s.joints.length, skel: s.skeleton })));
console.log("nodes", j.nodes.map((n, i) => `${i}:${n.name}${n.mesh !== undefined ? "[mesh" + n.mesh + "]" : ""}`).join(" "));
console.log("anims", j.animations?.length, "materials", j.materials?.map(m => m.name), "images", j.images?.length);
