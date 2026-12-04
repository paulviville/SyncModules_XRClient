/// Prints, per skinned mesh, the skin joints no vertex is weighted to.
/// node usedjoints.mjs <gltf-transform bundle> <file.glb>
import fs from "fs"; import { pathToFileURL } from "url";
const [ , , bundle, input ] = process.argv;
const { WebIO, ALL_EXTENSIONS } = await import( pathToFileURL( bundle ).href );
const doc = await new WebIO( ).registerExtensions( ALL_EXTENSIONS ).readBinary( new Uint8Array( fs.readFileSync( input ) ) );
for ( const node of doc.getRoot( ).listNodes( ) ) {
	const mesh = node.getMesh( ), skin = node.getSkin( ); if ( !mesh ) continue;
	const names = skin.listJoints( ).map( j => j.getName( ) ); const used = new Set( );
	for ( const prim of mesh.listPrimitives( ) ) {
		const J = prim.getAttribute( "JOINTS_0" ), W = prim.getAttribute( "WEIGHTS_0" ); const j = [ ], w = [ ];
		for ( let v = 0; v < J.getCount( ); v++ ) { J.getElement( v, j ); W.getElement( v, w ); for ( let k = 0; k < 4; k++ ) if ( w[ k ] > 0 ) used.add( names[ j[ k ] ] ); }
	}
	console.log( node.getName( ), "unused:", names.filter( n => !used.has( n ) ).join( " " ) );
}
