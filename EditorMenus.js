import * as THREE from './three/three.module.js';
import PrimitiveModule from "./SyncModules/objects/PrimitiveModule.js";
import PrimitiveView from "./SyncModulesViews/PrimitiveView.js";
import RadialMenu from "./RadialMenu/RadialMenu.js";

const HUES = 12;
const NEUTRALS = [ 0xffffff, 0xaaaaaa, 0x555555, 0x000000 ];

/**
 * 12 hues then 4 neutrals, red in the first quadrant.
 * @returns {THREE.Color[]}
 */
function wheelColors ( ) {
	const hues = Array.from( { length: HUES }, ( _, i ) => {
		return new THREE.Color( ).setHSL( i / HUES, 1, 0.5, THREE.SRGBColorSpace );
	} );
	return [ ...hues, ...NEUTRALS.map( hex => new THREE.Color( hex ) ) ];
}

/**
 * 16 colors, a sphere of the color in each quadrant. Value of the options: rgba, as PrimitiveModule.
 * @returns {RadialMenu}
 */
export function createColorMenu ( ) {
	const geometry = new THREE.SphereGeometry( 0.5, 16, 16 );

	return new RadialMenu( wheelColors( ).map( color => ( {
		value: [ ...color.toArray( ), 1 ],
		/// unlit: the color seen is the color set
		object: new THREE.Mesh( geometry, new THREE.MeshBasicMaterial( { color } ) ),
	} ) ) );
}

/**
 * Primitive types, the primitive in each quadrant. Value of the options: type, as PrimitiveModule.
 * @returns {RadialMenu}
 */
export function createPrimitiveMenu ( ) {
	const { primitiveTypes } = new PrimitiveModule( );

	return new RadialMenu( Object.values( primitiveTypes ).map( type => {
		const module = new PrimitiveModule( );
		module.updatePrimitive( type );
		/// the mesh alone, without the debug axes of the view
		const object = new PrimitiveView( module ).children.find( child => child.isMesh );

		return { value: type, object };
	} ) );
}
