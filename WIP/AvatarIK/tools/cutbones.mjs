/// Removes skin joints ( and their nodes, animation channels ) that no vertex uses and whose name matches.
/// node cutbones.mjs <gltf-transform bundle> <in.glb> <out.glb>
import fs from "fs"; import { pathToFileURL } from "url";
const [ , , bundle, input, output ] = process.argv;
const { WebIO, ALL_EXTENSIONS, prune } = await import( pathToFileURL( bundle ).href );
const io = new WebIO( ).registerExtensions( ALL_EXTENSIONS );
const doc = await io.readBinary( new Uint8Array( fs.readFileSync( input ) ) );
const root = doc.getRoot( );
const LEGS = /:(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End)$/;

for ( const skin of root.listSkins( ) ) {
	const joints = skin.listJoints( );
	const users = root.listNodes( ).filter( ( n ) => n.getSkin( ) === skin );
	const used = new Set( ); const j = [ ], w = [ ];
	const prims = users.flatMap( ( n ) => n.getMesh( ).listPrimitives( ) );
	for ( const prim of prims ) {
		const J = prim.getAttribute( "JOINTS_0" ), W = prim.getAttribute( "WEIGHTS_0" );
		for ( let v = 0; v < J.getCount( ); v++ ) { J.getElement( v, j ); W.getElement( v, w ); for ( let k = 0; k < 4; k++ ) if ( w[ k ] > 0 ) used.add( j[ k ] ); }
	}
	const removed = joints.map( ( n, i ) => LEGS.test( n.getName( ) ) && !used.has( i ) );
	const remap = [ ]; let next = 0;
	joints.forEach( ( n, i ) => { remap[ i ] = removed[ i ] ? -1 : next++; } );

	const IBM = skin.getInverseBindMatrices( ), ibm = IBM.getArray( );
	const kept = new Float32Array( next * 16 );
	joints.forEach( ( n, i ) => { if ( !removed[ i ] ) kept.set( ibm.subarray( i * 16, i * 16 + 16 ), remap[ i ] * 16 ); } );
	skin.setInverseBindMatrices( doc.createAccessor( ).setType( "MAT4" ).setArray( kept ).setBuffer( IBM.getBuffer( ) ) );

	for ( const J of new Set( prims.map( ( p ) => p.getAttribute( "JOINTS_0" ) ) ) ) {
		const a = J.getArray( ); for ( let i = 0; i < a.length; i++ ) a[ i ] = Math.max( 0, remap[ a[ i ] ] ); /// removed joints have weight 0
		J.setArray( a );
	}
	joints.forEach( ( n, i ) => { if ( removed[ i ] ) skin.removeJoint( n ); } );

	const gone = joints.filter( ( n, i ) => removed[ i ] );
	for ( const anim of root.listAnimations( ) ) for ( const ch of anim.listChannels( ) ) if ( gone.includes( ch.getTargetNode( ) ) ) ch.dispose( );
	for ( const n of gone ) n.dispose( );
	console.log( skin.getName( ), "joints", joints.length, "->", skin.listJoints( ).length, "removed", gone.map( ( n ) => n.getName( ) ).join( " " ) );
}
await doc.transform( prune( ) );
fs.writeFileSync( output, await io.writeBinary( doc ) );
console.log( output, fs.statSync( output ).size );
