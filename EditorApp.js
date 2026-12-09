import { Color, Vector3 } from './three/three.module.js';
import App from "./SyncModulesApp/App.js";
import ToolSet from "./SyncModulesApp/ToolSet.js";
import AvatarController from "./AvatarController.js";

/// modules the editor can select
const PICKABLE = [ "PrimitiveModule", "GLTFModule" ];

/**
 * Color of a joystick position: angle -> hue, distance -> saturation.
 * @param {number} x - -1..1
 * @param {number} y - -1..1
 * @returns {number[]} rgb
 */
function colorWheel ( x, y ) {
	const angle = Math.atan2( -y, x );

	const hue = ( ( angle / ( Math.PI * 2 ) ) + 1 ) % 1;
	const saturation = Math.min( 1, Math.sqrt( x * x + y * y ) );
	const lightness = 0.5;

	return new Color( ).setHSL( hue, saturation, lightness ).toArray( );
}

/**
 * @typedef {import( "./SyncModulesApp/App.js" ).AppContext & {
 * 	stage: import( "./SyncModulesApp/XRStage.js" ).default,
 * 	input: import( "./SyncModulesApp/InputRouter.js" ).default,
 * 	cameraModule: import( "./SyncModules/CameraModule.js" ).default,
 * }} EditorContext
 */

/**
 * Editor of the XR client: creates, selects, moves, recolors, duplicates and deletes primitives,
 * moves glTF nodes. In XR, this user's avatar follows the headset and controllers.
 *
 * Actions: select ( with a ray ), aim ( laser, with a ray ), spawn, delete, duplicate, cycleMode,
 * cyclePrimitive. Axis: color. Poses: head, leftGrip, rightGrip. Pointers drive the gizmos.
 */
export default class EditorApp extends App {
	#tools;
	#cameraModule;
	#avatarController;
	#laser; /// LineModule, XR only

	/** @param {EditorContext} context */
	constructor ( context ) {
		super( context );

		this.#cameraModule = context.cameraModule;
	}

	start ( ) {
		super.start( );

		const { session, stage, input } = this;
		this.#tools = new ToolSet( stage );
		this.#avatarController = new AvatarController( {
			addModule: ( type ) => session.addModule( type, true, true ),
			getModule: ( moduleUUID ) => session.getModule( moduleUUID ),
			getView: ( module ) => stage.getView( module ),
		} );

		/// a selected module removed by a peer
		const registry = session.modulesRegistry;
		this.listen( registry, registry.commands.removeModule, ( { UUID } ) => {
			if ( this.#tools.module?.UUID == UUID ) {
				this.#tools.select( undefined );
			}
		} );

		this.track( input.onPointer( ( event ) => {
			if ( event.source != "mouse" ) {
				this.#tools.pointer( event );
			}
		} ) );
		this.track( input.onAction( "select", ( event ) => this.#select( event ) ) );
		this.track( input.onAction( "aim", ( event ) => this.#aim( event ) ) );
		this.track( input.onAction( "spawn", ( event ) => this.#spawn( event ) ) );
		this.track( input.onAction( "delete", ( ) => this.#delete( ) ) );
		this.track( input.onAction( "duplicate", ( ) => this.#duplicate( ) ) );
		this.track( input.onAction( "cycleMode", ( ) => this.#tools.cycleMode( ) ) );
		this.track( input.onAction( "cyclePrimitive", ( ) => this.#cyclePrimitive( ) ) );
		this.track( input.onAxis( "color", ( x, y ) => this.#color( x, y ) ) );

		/// hands: grip pose ( the controller models are authored in grip space )
		const avatarTargets = { head: "head", left: "leftGrip", right: "rightGrip" };
		for ( const [ role, target ] of Object.entries( avatarTargets ) ) {
			this.track( input.onPose( target, ( pose ) => this.#avatarController.setPose( role, pose ) ) );
		}

		const onSessionStart = ( ) => this.#onSessionStart( );
		const onSessionEnd = ( ) => this.#avatarController.untrack( );
		stage.addEventListener( "sessionstart", onSessionStart );
		stage.addEventListener( "sessionend", onSessionEnd );
		this.track( ( ) => {
			stage.removeEventListener( "sessionstart", onSessionStart );
			stage.removeEventListener( "sessionend", onSessionEnd );
		} );
	}

	update ( time, frame ) {
		if ( this.stage.presenting ) {
			this.#avatarController.flush( );
		}
	}

	/**
	 * Avatar ( reused from the page URL ), laser, and the page camera removed: the avatar head is the camera.
	 */
	#onSessionStart ( ) {
		const { session } = this;

		const url = new URL( window.location );
		const avatar = this.#avatarController.setup( url.searchParams.get( "avatarUUID" ) ?? undefined );
		url.searchParams.set( "avatarUUID", avatar.UUID );
		history.replaceState( { }, "", url );

		this.#laser ??= session.addModule( "LineModule", true, true );

		if ( this.#cameraModule && session.getModule( this.#cameraModule.UUID ) ) {
			session.removeModule( this.#cameraModule.UUID, true );
		}
	}

	/**
	 * @param {import( "./SyncModulesApp/InputRouter.js" ).ActionEvent} event
	 * @returns {import( "./SyncModulesApp/Picker.js" ).PickResult|undefined}
	 */
	#pick ( event ) {
		if ( event.ray === undefined ) {
			return undefined;
		}

		return this.stage.pick( event.ray, { types: PICKABLE, skipLocked: true } );
	}

	/** @param {import( "./SyncModulesApp/InputRouter.js" ).ActionEvent} event */
	#select ( event ) {
		if ( event.source == "mouse" && this.#tools.busy ) {
			return;
		}

		this.#laser?.updateLine( { origin: [ 0, 0, 0 ], end: [ 0, 0, 0 ] }, true );
		this.#tools.select( this.#pick( event )?.module );
	}

	/**
	 * Laser from the ray to the hit, or 10 m long.
	 * @param {import( "./SyncModulesApp/InputRouter.js" ).ActionEvent} event
	 */
	#aim ( event ) {
		if ( this.#laser === undefined || event.ray === undefined ) {
			return;
		}

		const hit = this.#pick( event );
		const end = event.ray.at( hit?.distance ?? 10.0, event.ray.origin.clone( ) );
		this.#laser.updateLine( { origin: event.ray.origin.toArray( ), end: end.toArray( ) }, true );
	}

	/**
	 * New primitive at the source position ( XR ), 2 m in front of the camera otherwise.
	 * @param {import( "./SyncModulesApp/InputRouter.js" ).ActionEvent} event
	 */
	#spawn ( event ) {
		const translation = event.ray
			? event.ray.origin.toArray( )
			: this.stage.camera.localToWorld( new Vector3( 0, 0, -2 ) ).toArray( );

		const primitive = this.session.addModule( "PrimitiveModule", true, false );
		primitive.updateTransform( { translation, scale: [ 0.1, 0.1, 0.1 ] }, true );
		this.#tools.select( primitive );
	}

	#delete ( ) {
		const module = this.#selectedPrimitive( );
		if ( module === undefined ) {
			return;
		}

		this.#tools.select( undefined );
		this.session.removeModule( module.UUID, true );
	}

	#duplicate ( ) {
		const source = this.#selectedPrimitive( );
		if ( source === undefined ) {
			return;
		}

		const primitive = this.session.addModule( "PrimitiveModule", true, false );
		primitive.updateTransform( source.transform, true );
		primitive.updatePrimitive( source.primitive, true );
		primitive.updateColor( source.color, true );
		this.#tools.select( primitive );
	}

	/**
	 * Sphere -> Cube -> Cone -> Cylinder -> Capsule -> Sphere
	 */
	#cyclePrimitive ( ) {
		const primitive = this.#selectedPrimitive( );
		if ( primitive === undefined ) {
			return;
		}

		const { Sphere, Cube, Cone, Cylinder, Capsule } = primitive.primitiveTypes;
		const cycle = [ Sphere, Cube, Cone, Cylinder, Capsule ];
		const next = cycle[ ( cycle.indexOf( primitive.primitive ) + 1 ) % cycle.length ];
		primitive.updatePrimitive( next, true );
	}

	/**
	 * @param {number} x
	 * @param {number} y
	 */
	#color ( x, y ) {
		const primitive = this.#selectedPrimitive( );
		if ( primitive === undefined || ( x == 0 && y == 0 ) ) {
			return;
		}

		primitive.updateColor( [ ...colorWheel( x, y ), 1 ], true );
	}

	/** @returns {import( "./SyncModules/PrimitiveModule.js" ).default|undefined} */
	#selectedPrimitive ( ) {
		const module = this.#tools.module;
		return module?.type == "PrimitiveModule" ? module : undefined;
	}
}
