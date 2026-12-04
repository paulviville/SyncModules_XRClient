/// Sets node rotations ( a pose kept by the skin: inverse bind matrices unchanged ) and removes the animations.
/// node bakepose.mjs <gltf-transform bundle> <in.glb> <out.glb> <pose.json: node name -> quaternion>
import fs from "fs"; import { pathToFileURL } from "url";
const [ , , bundle, input, output, poseFile ] = process.argv;
const { WebIO, ALL_EXTENSIONS, prune } = await import( pathToFileURL( bundle ).href );
const io = new WebIO( ).registerExtensions( ALL_EXTENSIONS );
const doc = await io.readBinary( new Uint8Array( fs.readFileSync( input ) ) );
const pose = JSON.parse( fs.readFileSync( poseFile, "utf8" ) );
let set = 0;
for ( const node of doc.getRoot( ).listNodes( ) ) if ( pose[ node.getName( ) ] ) { node.setRotation( pose[ node.getName( ) ] ); set++; }
for ( const anim of doc.getRoot( ).listAnimations( ) ) anim.dispose( );
await doc.transform( prune( ) );
fs.writeFileSync( output, await io.writeBinary( doc ) );
console.log( "rotations set", set, "/", Object.keys( pose ).length, output, fs.statSync( output ).size );
