import AvatarModule from "./SyncModules/objects/AvatarModule.js";
import MeshModule from "./SyncModules/objects/MeshModule.js";
import GLBImportController from "./SyncModulesViews/Controllers/GLBImportController.js";

const { roles } = AvatarModule;

/**
 * Look of each role ( V2 ): a glb in a MeshModule placed under the role part ( the glb root node
 * transform is kept ), none for the head.
 * The offset is in the part space: the head part is at the viewer pose, the hands parts at the grip
 * poses ( the controller models are WebXR input profile models, authored in grip space ), the chest
 * part at the head position, turned around the vertical axis only ( back toward +z ).
 *
 * Chest: mixamo upper body ( legs and hands removed, the controllers stand for the hands ), its head
 * and arms posed by AvatarView ( IK ). Turned to face -z, its eyes ( about 1.68 m high, 8 cm in front of the head bone ) at the part origin.
 */
const GLB_LOOKS = Object.freeze( {
	left: { url: new URL( "./left.glb", import.meta.url ).href },
	right: { url: new URL( "./right.glb", import.meta.url ).href },
	chest: {
		url: new URL( "./YbotUpperHandless.glb", import.meta.url ).href,
		transform: { translation: [ 0, -1.68, 0.08 ], rotation: [ 0, 1, 0, 0 ] },
	},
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
 * Modules: the avatar, one ObjectModule part per role, one MeshModule look under each part.
 * All owned by this client and locked.
 */
export default class AvatarController {
	#callbacks;
	#avatar;
	#pose = { }; /// role -> pose received this frame
	#tracked = new Set( ); /// roles sent as tracked
	#glbImport; /// created with the first look, needs the registry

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
	 * @param {import( "./SyncModules/objects/AvatarModule.js" ).Pose} transform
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
	 * Avatar, parts and glb looks, synced and owned. The looks are created empty, their glb is sent
	 * once fetched.
	 * @returns {AvatarModule}
	 */
	#createAvatar ( ) {
		const addModule = this.#callbacks.addModule;

		const avatar = addModule( AvatarModule.type );
		avatar.setLabel( "avatar", true );

		const parts = { };
		for ( const role of Object.values( roles ) ) {
			const part = addModule( "ObjectModule" );
			part.setLabel( `avatar ${ role }`, true );

			part.setLock( true, true );
			parts[ role ] = part.UUID;

			if ( GLB_LOOKS[ role ] === undefined ) {
				continue;
			}

			const { url, transform } = GLB_LOOKS[ role ];
			const look = addModule( MeshModule.type );
			look.setLabel( `avatar ${ role } look`, true );
			if ( transform ) {
				look.updateTransform( transform, true );
			}
			part.addChildren( [ look.UUID ], true );
			look.setLock( true, true );

			this.#loadLook( look, url );
		}

		avatar.setParts( parts, true );
		avatar.setLock( true, true );

		return avatar;
	}

	/**
	 * Fetches the glb and sends it in the look ( synced ). A failure leaves the look empty.
	 * @param {MeshModule} look
	 * @param {string} url
	 */
	async #loadLook ( look, url ) {
		this.#glbImport ??= new GLBImportController( look.registry );

		try {
			const file = await this.#glbImport.fetchFile( url );
			await this.#glbImport.importAsMesh( file, { module: look } );
		} catch ( error ) {
			console.warn( `AvatarController - ${ look.label }:`, error );
		}
	}
}
