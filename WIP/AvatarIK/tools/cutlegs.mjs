/// Upper body of a mixamo glb: removes the leg triangles ( legs weights, Hips weights below cutY ),
/// the unused vertices and the animations. The skeleton is kept whole.
/// node cutlegs.mjs <gltf-transform bundle> <in.glb> <out.glb> [cutY per mesh name, mesh space: "Mesh=1.0,Mesh.001=2"]
import fs from "fs";
import { pathToFileURL } from "url";
const [ , , bundle, input, output, cuts = "" ] = process.argv;
const cutYs = Object.fromEntries( cuts.split( "," ).filter( Boolean ).map( ( c ) => c.split( "=" ) ).map( ( [ n, y ] ) => [ n, Number( y ) ] ) );
const { WebIO, ALL_EXTENSIONS, prune } = await import( pathToFileURL( bundle ).href );

const io = new WebIO( ).registerExtensions( ALL_EXTENSIONS );
const doc = await io.readBinary( new Uint8Array( fs.readFileSync( input ) ) );
const root = doc.getRoot( );

const LEGS = /:(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End)$/;
const HIPS = /:Hips$/;

for ( const anim of root.listAnimations( ) ) anim.dispose( );

for ( const node of root.listNodes( ) ) {
	const mesh = node.getMesh( ), skin = node.getSkin( );
	if ( !mesh || !skin ) continue;
	const names = skin.listJoints( ).map( ( j ) => j.getName( ) );

	for ( const prim of mesh.listPrimitives( ) ) {
		const P = prim.getAttribute( "POSITION" ), J = prim.getAttribute( "JOINTS_0" ), W = prim.getAttribute( "WEIGHTS_0" );
		const count = P.getCount( );
		const drop = new Uint8Array( count );
		const p = [ ], j = [ ], w = [ ];
		for ( let v = 0; v < count; v++ ) {
			P.getElement( v, p ); J.getElement( v, j ); W.getElement( v, w );
			let legs = 0, hips = 0;
			for ( let k = 0; k < 4; k++ ) {
				if ( LEGS.test( names[ j[ k ] ] ) ) legs += w[ k ];
				if ( HIPS.test( names[ j[ k ] ] ) ) hips += w[ k ];
			}
			drop[ v ] = legs > 0.5 || ( hips > 0.5 && p[ 1 ] < ( cutYs[ mesh.getName( ) ] ?? 1.0 ) );
		}

		const indices = prim.getIndices( ).getArray( );
		const kept = [ ];
		for ( let t = 0; t < indices.length; t += 3 ) {
			const a = indices[ t ], b = indices[ t + 1 ], c = indices[ t + 2 ];
			if ( !( drop[ a ] || drop[ b ] || drop[ c ] ) ) kept.push( a, b, c );
		}

		/// compact: only the vertices still used
		const remap = new Int32Array( count ).fill( -1 );
		let used = 0;
		for ( const i of kept ) if ( remap[ i ] < 0 ) remap[ i ] = used++;
		for ( const semantic of prim.listSemantics( ) ) {
			const attribute = prim.getAttribute( semantic );
			const size = attribute.getElementSize( ), src = attribute.getArray( );
			const dst = new src.constructor( used * size );
			for ( let v = 0; v < count; v++ ) if ( remap[ v ] >= 0 ) dst.set( src.subarray( v * size, v * size + size ), remap[ v ] * size );
			prim.setAttribute( semantic, doc.createAccessor( ).setType( attribute.getType( ) ).setArray( dst )
				.setNormalized( attribute.getNormalized( ) ).setBuffer( attribute.getBuffer( ) ) );
		}
		const newIndices = new ( used > 65535 ? Uint32Array : Uint16Array )( kept.map( ( i ) => remap[ i ] ) );
		prim.setIndices( doc.createAccessor( ).setType( "SCALAR" ).setArray( newIndices ).setBuffer( prim.getIndices( ).getBuffer( ) ) );
		console.log( mesh.getName( ), "triangles", indices.length / 3, "->", kept.length / 3, "vertices", count, "->", used );
	}
}

await doc.transform( prune( ) );
fs.writeFileSync( output, await io.writeBinary( doc ) );
console.log( output, fs.statSync( output ).size );
