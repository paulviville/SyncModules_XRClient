import { Group } from '../three/three.module.js';

/**
 * @typedef {Object} RadialMenuBindings
 * @property {string} show - action showing the menu ( joystick touched )
 * @property {string} hide - action hiding the menu ( joystick released )
 * @property {string} axis - axis pointing to a quadrant
 * @property {"left"|"right"} hand - controller holding the menu
 */

/**
 * Place of the menu in the grip space of a controller, above the joystick and parallel to it.
 * Measured on the joystick of the PICO 4 Ultra controllers ( left.glb, right.glb ).
 */
const PLACES = {
	left: { position: [ -0.010, 0.049, -0.055 ], tilt: -0.54 },
	right: { position: [ 0.010, 0.049, -0.055 ], tilt: -0.54 },
};

/**
 * Attaches a RadialMenu to the joystick of a controller: follows its grip pose, shown while the
 * joystick is touched, pointed by its axes.
 *
 * Listens to the intents of an InputRouter: the buttons and joysticks behind the bindings names are
 * set by the client.
 */
export default class RadialMenuController {
	#menu;
	#anchor = new Group( ); /// grip pose
	#unsubscribes;

	/**
	 * @param {import( "./RadialMenu.js" ).default} menu
	 * @param {import( "../SyncModulesApp/XRStage.js" ).default} stage
	 * @param {import( "../SyncModulesApp/InputRouter.js" ).default} input
	 * @param {RadialMenuBindings} bindings
	 */
	constructor ( menu, stage, input, { show, hide, axis, hand } ) {
		this.#menu = menu;

		const { position, tilt } = PLACES[ hand ];
		menu.position.fromArray( position );
		menu.rotation.x = tilt;
		this.#anchor.add( menu );
		stage.scene.add( this.#anchor );

		const onSessionEnd = ( ) => menu.hide( false );
		stage.addEventListener( "sessionend", onSessionEnd );

		this.#unsubscribes = [
			input.onAction( show, ( ) => menu.show( ) ),
			input.onAction( hide, ( ) => menu.hide( ) ),
			input.onAxis( axis, ( x, y ) => menu.point( x, y ) ),
			input.onPose( `${ hand }Grip`, ( { translation, rotation } ) => {
				this.#anchor.position.fromArray( translation );
				this.#anchor.quaternion.fromArray( rotation );
			} ),
			( ) => stage.removeEventListener( "sessionend", onSessionEnd ),
		];
	}

	/** @returns {import( "./RadialMenu.js" ).default} */
	get menu ( ) {
		return this.#menu;
	}

	/**
	 * Stops listening to the input, removes and disposes the menu.
	 */
	dispose ( ) {
		this.#unsubscribes.splice( 0 ).forEach( unsubscribe => unsubscribe( ) );
		this.#menu.dispose( );
		this.#anchor.removeFromParent( );
	}
}
