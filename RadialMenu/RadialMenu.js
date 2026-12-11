import * as THREE from '../three/three.module.js';

/**
 * @typedef {Object} RadialMenuOption
 * @property {*} value - what the option stands for, given back by the events
 * @property {THREE.Object3D} [object] - shown in the quadrant, centered and scaled to fit
 */

/**
 * @typedef {Object} RadialMenuSettings
 * @property {number} [innerRadius] - m
 * @property {number} [outerRadius] - m
 * @property {number} [border] - width of the highlight frame, m
 * @property {number} [objectScale] - size of the objects, relative to the quadrant
 * @property {number} [deadZone] - joystick distance ( 0 to 1 ) under which the quadrant does not change
 * @property {number} [hysteresis] - angle past a quadrant edge before leaving it, relative to the quadrant
 * @property {THREE.ColorRepresentation} [color] - quadrants
 * @property {THREE.ColorRepresentation} [highlightColor] - frame of the highlighted quadrant
 * @property {THREE.ColorRepresentation} [arrowColor]
 */

/**
 * Data of the events: index and option of the highlighted quadrant, -1 and undefined when none.
 * @typedef {Object} RadialMenuEvent
 * @property {"show"|"hide"|"change"|"select"} type
 * @property {number} index
 * @property {RadialMenuOption} [option]
 */

/** @type {RadialMenuSettings} */
const DEFAULT_SETTINGS = {
	innerRadius: 0.05,
	outerRadius: 0.09,
	border: 0.0035,
	objectScale: 0.65,
	deadZone: 0.5,
	hysteresis: 0.15,
	color: 0x3f5a8f,
	highlightColor: 0x1a100f,
	arrowColor: 0xb52b00,
};

const LIFT = 0.0005; /// between the flat layers, against z-fighting

/**
 * Ring divided in n quadrants, one per option, with an arrow in its center.
 *
 * Lies in its xz plane, facing +y. Quadrant 0 is centered on -z ( joystick pushed forward ), the next
 * ones follow clockwise. Knows nothing of the input: see RadialMenuController.
 *
 * Events ( addEventListener, see RadialMenuEvent ):
 * - show: displayed, nothing highlighted yet,
 * - change: another quadrant is highlighted,
 * - select: hidden with a quadrant highlighted, sent before hide,
 * - hide: hidden.
 */
export default class RadialMenu extends THREE.Group {
	#options;
	#settings;
	#index = -1;

	#quadrantMaterial;
	#edgeMaterial = new THREE.LineBasicMaterial( { color: 0x000000 } );
	#geometries = [ ];
	#frame; /// around the highlighted quadrant
	#arrow;

	/**
	 * @param {RadialMenuOption[]} options - at least 2
	 * @param {RadialMenuSettings} [settings]
	 */
	constructor ( options, settings = { } ) {
		super( );

		this.#options = [ ...options ];
		this.#settings = { ...DEFAULT_SETTINGS, ...settings };
		this.#quadrantMaterial = RadialMenu.#flatMaterial( this.#settings.color );

		this.#addQuadrants( );
		this.#addFrame( );
		this.#addArrow( );

		this.visible = false;
	}

	/** @returns {RadialMenuOption[]} copy */
	get options ( ) {
		return [ ...this.#options ];
	}

	/** @returns {number} highlighted quadrant, -1 when none */
	get index ( ) {
		return this.#index;
	}

	/** @returns {RadialMenuOption|undefined} option of the highlighted quadrant */
	get option ( ) {
		return this.#options[ this.#index ];
	}

	/**
	 * Displays the menu, nothing highlighted.
	 */
	show ( ) {
		if ( this.visible ) {
			return;
		}

		this.#highlight( -1 );
		this.visible = true;
		this.#dispatch( "show" );
	}

	/**
	 * Hides the menu, selecting the highlighted quadrant.
	 * @param {boolean} [select] - false to close without the select event
	 */
	hide ( select = true ) {
		if ( !this.visible ) {
			return;
		}

		this.visible = false;
		if ( select && this.#index != -1 ) {
			this.#dispatch( "select" );
		}
		this.#dispatch( "hide" );
	}

	/**
	 * Highlights the quadrant in the direction of the joystick. Ignored while hidden or in the dead
	 * zone: the joystick going back to its center keeps the last quadrant.
	 * @param {number} x - -1 ( left ) to 1 ( right )
	 * @param {number} y - -1 ( forward ) to 1 ( backward ), as WebXR gamepads
	 */
	point ( x, y ) {
		if ( !this.visible || Math.hypot( x, y ) < this.#settings.deadZone ) {
			return;
		}

		const count = this.#options.length;
		/// clockwise from forward, in quadrants
		const direction = Math.atan2( x, -y ) / this.#step;

		if ( this.#index != -1 ) {
			const offset = direction - this.#index;
			const distance = Math.abs( offset - Math.round( offset / count ) * count );
			if ( distance < 0.5 + this.#settings.hysteresis ) {
				return;
			}
		}

		this.#highlight( ( Math.round( direction ) + count ) % count );
		this.#dispatch( "change" );
	}

	/**
	 * Removes the menu and disposes its resources. The objects of the options belong to the caller.
	 */
	dispose ( ) {
		this.removeFromParent( );
		this.#geometries.forEach( geometry => geometry.dispose( ) );
		this.#quadrantMaterial.dispose( );
		this.#edgeMaterial.dispose( );
		this.#frame.material.dispose( );
		this.#arrow.material.dispose( );
	}

	/** @returns {number} angle of a quadrant */
	get #step ( ) {
		return 2 * Math.PI / this.#options.length;
	}

	/** @param {string} type */
	#dispatch ( type ) {
		this.dispatchEvent( { type, index: this.#index, option: this.option } );
	}

	/** @param {number} index - -1 for none */
	#highlight ( index ) {
		this.#index = index;

		for ( const mark of [ this.#frame, this.#arrow ] ) {
			mark.visible = index != -1;
			mark.rotation.y = -index * this.#step;
		}
	}

	#addQuadrants ( ) {
		const { innerRadius, outerRadius, objectScale } = this.#settings;
		const shape = this.#quadrantShape( );
		const geometry = this.#layFlat( new THREE.ShapeGeometry( shape, this.#segments ) );
		const points = shape.getPoints( this.#segments ).map( ( { x, y } ) => new THREE.Vector3( x, LIFT, -y ) );
		const edgeGeometry = new THREE.BufferGeometry( ).setFromPoints( points );
		this.#geometries.push( edgeGeometry );

		const radius = ( innerRadius + outerRadius ) / 2;
		/// limited by the width of the ring, or of the quadrant when there are many
		const chord = 2 * radius * Math.sin( Math.min( Math.PI, this.#step ) / 2 );
		const size = objectScale * Math.min( outerRadius - innerRadius, chord );

		this.#options.forEach( ( { object }, index ) => {
			const quadrant = new THREE.Group( );
			quadrant.rotation.y = -index * this.#step;
			quadrant.add( new THREE.Mesh( geometry, this.#quadrantMaterial ) );
			quadrant.add( new THREE.LineLoop( edgeGeometry, this.#edgeMaterial ) );

			if ( object ) {
				const holder = RadialMenu.#fit( object, size );
				holder.position.set( 0, size / 2 + 4 * LIFT, -radius );
				holder.rotation.y = index * this.#step; /// same orientation in every quadrant
				quadrant.add( holder );
			}

			this.add( quadrant );
		} );
	}

	#addFrame ( ) {
		const shape = this.#quadrantShape( );
		shape.holes.push( this.#quadrantShape( this.#settings.border ) );

		const geometry = this.#layFlat( new THREE.ShapeGeometry( shape, this.#segments ) );
		this.#frame = new THREE.Mesh( geometry, RadialMenu.#flatMaterial( this.#settings.highlightColor ) );
		this.#frame.position.y = 2 * LIFT;
		this.#frame.visible = false;
		this.add( this.#frame );
	}

	#addArrow ( ) {
		const length = this.#settings.innerRadius * 0.7;
		const shape = new THREE.Shape( [
			new THREE.Vector2( 0, 0 ),
			new THREE.Vector2( length * 0.35, length * 0.35 ),
			new THREE.Vector2( 0, length ),
			new THREE.Vector2( -length * 0.35, length * 0.35 ),
		] );

		const geometry = this.#layFlat( new THREE.ShapeGeometry( shape ) );
		this.#arrow = new THREE.Mesh( geometry, RadialMenu.#flatMaterial( this.#settings.arrowColor ) );
		this.#arrow.visible = false;
		this.add( this.#arrow );
	}

	/** @returns {number} segments of the arcs of a quadrant, 64 at least for the whole ring */
	get #segments ( ) {
		return Math.ceil( 64 / this.#options.length );
	}

	/**
	 * Quadrant centered on +y, in the xy plane.
	 * @param {number} [inset] - m, on each side
	 * @returns {THREE.Shape}
	 */
	#quadrantShape ( inset = 0 ) {
		const inner = this.#settings.innerRadius + inset;
		const outer = this.#settings.outerRadius - inset;
		/// the sides stay parallel to the edges of the quadrant
		const innerHalf = this.#step / 2 - Math.asin( inset / inner );
		const outerHalf = this.#step / 2 - Math.asin( inset / outer );
		const up = Math.PI / 2;

		const shape = new THREE.Shape( );
		shape.absarc( 0, 0, outer, up - outerHalf, up + outerHalf, false );
		shape.absarc( 0, 0, inner, up + innerHalf, up - innerHalf, true );
		shape.closePath( );
		return shape;
	}

	/**
	 * From the xy plane to the xz one, +y to -z.
	 * @param {THREE.BufferGeometry} geometry
	 * @returns {THREE.BufferGeometry}
	 */
	#layFlat ( geometry ) {
		this.#geometries.push( geometry );
		return geometry.rotateX( -Math.PI / 2 );
	}

	/**
	 * @param {THREE.Object3D} object
	 * @param {number} size
	 * @returns {THREE.Group} the object, centered and scaled
	 */
	static #fit ( object, size ) {
		const holder = new THREE.Group( );
		holder.add( object );

		const box = new THREE.Box3( ).setFromObject( holder );
		const { x, y, z } = box.getSize( new THREE.Vector3( ) );
		const scale = size / ( Math.max( x, y, z ) || 1 );

		object.position.sub( box.getCenter( new THREE.Vector3( ) ) );
		holder.scale.setScalar( scale );
		return holder;
	}

	/**
	 * @param {THREE.ColorRepresentation} color
	 * @returns {THREE.MeshBasicMaterial} unlit, seen from both sides
	 */
	static #flatMaterial ( color ) {
		return new THREE.MeshBasicMaterial( { color, side: THREE.DoubleSide } );
	}
}
