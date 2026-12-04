import AvatarModule from "./SyncModules/AvatarModule.js";
import OPrimitiveModule from "./SyncModules/OPrimitiveModule.js";

const { roles } = AvatarModule;
const { primitiveTypes } = OPrimitiveModule;

/**
 * Look of each role ( V0 ): a primitive placed under the role part.
 * The offset is in the part space: the head and hands parts are at the XR poses ( hands: target ray,
 * pointing toward -z ), the chest part at the head position, turned around the vertical axis only.
 */
const PRIMITIVE_LOOKS = Object.freeze( {
	head: { primitive: primitiveTypes.Cube, transform: { translation: [ 0, 0, 0.02 ], scale: [ 0.18, 0.22, 0.2 ] } },
	left: { primitive: primitiveTypes.Cube, transform: { translation: [ 0, 0, 0.04 ], scale: [ 0.04, 0.04, 0.12 ] } },
	right: { primitive: primitiveTypes.Cube, transform: { translation: [ 0, 0, 0.04 ], scale: [ 0.04, 0.04, 0.12 ] } },
	chest: { primitive: primitiveTypes.Capsule, transform: { translation: [ 0, -0.45, 0.08 ], scale: [ 0.3, 0.3, 0.15 ] } },
} );

/**
 * @typedef {Object} AvatarCallbacks - SceneController callbacks used here
 * @property {( type: string, visible?: boolean, own?: boolean ) => Object} addModule - synced, owned by default
 * @property {( moduleUUID: string ) => Object|undefined} getModule
 * @property {( module: Object ) => Object|undefined} getView
 */

/**
 * Avatar of this XR user: creates it ( or reuses it ), gathers the XR poses of a frame and sends
 * them in one AvatarModule.updatePose.
 *
 * Modules: the avatar, one ObjectModule part per role, one OPrimitiveModule look under each part.
 * All owned by this client and locked.
 */
export default class AvatarController {
	#callbacks;
	#avatar;
	#pose = { }; /// role -> pose received this frame
	#tracked = new Set( ); /// roles sent as tracked

	/**
	 * @param {AvatarCallbacks} callbacks
	 */
	constructor ( callbacks ) {
		this.#callbacks = callbacks;
	}

	/** @returns {AvatarModule|undefined} */
	get avatar ( ) {
		return this.#avatar;
	}

	/**
	 * Reuses the avatar avatarUUID if it exists, creates a new one otherwise. Hides the head locally.
	 * @param {string} [avatarUUID]
	 * @returns {AvatarModule}
	 */
	setup ( avatarUUID ) {
		let avatar = avatarUUID ? this.#callbacks.getModule( avatarUUID ) : undefined;
		if ( avatar?.type != AvatarModule.type ) {
			avatar = this.#createAvatar( );
		}

		this.#avatar = avatar;
		this.#callbacks.getView( avatar )?.setHidden?.( roles.head );

		return avatar;
	}

	/**
	 * Pose of a role for the current frame, sent by flush.
	 * @param {string} role - head, left or right
	 * @param {import( "./SyncModules/AvatarModule.js" ).Pose} transform
	 */
	setPose ( role, transform ) {
		this.#pose[ role ] = {
			translation: transform.translation,
			rotation: transform.rotation,
		};
	}

	/**
	 * Sends the poses of the frame in one command. A role tracked before and without pose this frame
	 * is sent as not tracked ( once ).
	 */
	flush ( ) {
		if ( this.#avatar === undefined ) {
			return;
		}

		const pose = this.#pose;
		for ( const role of this.#tracked ) {
			if ( pose[ role ] === undefined ) {
				pose[ role ] = null;
			}
		}

		this.#pose = { };
		if ( !Object.keys( pose ).length ) {
			return;
		}

		for ( const [ role, rolePose ] of Object.entries( pose ) ) {
			if ( rolePose === null ) {
				this.#tracked.delete( role );
			} else {
				this.#tracked.add( role );
			}
		}

		this.#avatar.updatePose( pose, true );
	}

	/**
	 * Every role not tracked anymore ( XR session end ): the avatar parts are hidden.
	 */
	untrack ( ) {
		this.#pose = { };
		this.#tracked = new Set( AvatarModule.trackedRoles );
		this.flush( );
	}

	/**
	 * Avatar, parts and primitive looks, synced and owned. The color is random per user.
	 * @returns {AvatarModule}
	 */
	#createAvatar ( ) {
		const addModule = this.#callbacks.addModule;
		const color = AvatarController.#randomColor( );

		const avatar = addModule( AvatarModule.type );
		avatar.setLabel( "avatar", true );

		const parts = { };
		for ( const role of Object.values( roles ) ) {
			const part = addModule( "ObjectModule" );
			part.setLabel( `avatar ${ role }`, true );

			const { primitive, transform } = PRIMITIVE_LOOKS[ role ];
			const look = addModule( OPrimitiveModule.type );
			look.setLabel( `avatar ${ role } look`, true );
			look.setPrimitive( primitive, true );
			look.setColor( color, true );
			look.updateTransform( transform, true );
			part.addChildren( [ look.UUID ], true );

			part.setLock( true, true );
			look.setLock( true, true );
			parts[ role ] = part.UUID;
		}

		avatar.setParts( parts, true );
		avatar.setLock( true, true );

		return avatar;
	}

	/** @returns {number[]} rgba, saturated color of random hue */
	static #randomColor ( ) {
		const hue = Math.random( );
		const channel = ( n ) => {
			const k = ( n + hue * 12 ) % 12;
			return 0.5 - 0.4 * Math.max( -1, Math.min( k - 3, 9 - k, 1 ) );
		};
		return [ channel( 0 ), channel( 8 ), channel( 4 ), 1 ];
	}
}
