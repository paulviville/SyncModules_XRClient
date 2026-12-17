import AvatarModule from "../SyncModules/objects/AvatarModule.js";
import AvatarIK from "./AvatarIK.js";
import ObjectView from "./ObjectView.js";
import ViewTypes from "./ViewTypes.js";

/**
 * Tracked user. The parts are child modules: their views are placed under this view by ObjectView
 * and moved by their own transforms ( set by AvatarModule.updatePose ).
 *
 * Shows a part only while its role is tracked ( the chest follows the head ) and not hidden locally:
 * the user of the avatar hides its own head, which would block the camera.
 *
 * Body: if the chest part holds a humanoid skeleton ( mixamo bone names, e.g. an upper body glb ), its
 * head and arms follow the head and hands parts ( AvatarIK ), solved on every pose. A hidden head
 * collapses the skeleton head.
 */
export default class AvatarView extends ObjectView {
	static type = AvatarModule.type;

	/// role -> role whose tracking shows it
	static trackedBy = Object.freeze( {
		head: "head",
		left: "left",
		right: "right",
		chest: "head",
	} );

	#hidden = new Set( ); /// roles hidden locally
	#partViews = new Map( ); /// role -> part view whose visibility is set here
	#onChildAdded = ( ) => this.#updateParts( );
	#ik; /// AvatarIK of the chest part skeleton, found again when the chest look changes

	/**
	 * @param {AvatarModule} module
	 * @param {import( "./ViewsRegistry.js" ).default} [registry]
	 */
	constructor ( module, registry ) {
		super( module, registry );

		/// a part view created after this view is added by ViewsRegistry
		this.addEventListener( "childadded", this.#onChildAdded );

		this.#updateParts( );
	}

	setCallbacks ( ) {
		super.setCallbacks( );

		this.listen( this.module.commands.setParts,
			( ) => this.#updateParts( )
		);
		this.listen( this.module.commands.setTracked,
			( ) => this.#updateParts( )
		);
		this.listen( this.module.commands.updatePose,
			( ) => this.#solveBody( )
		);
	}

	/**
	 * Hides a role locally, not synchronized.
	 * @param {string} role - one of AvatarModule.roles
	 * @param {boolean} [hidden]
	 */
	setHidden ( role, hidden = true ) {
		if ( hidden ) {
			this.#hidden.add( role );
		} else {
			this.#hidden.delete( role );
		}

		this.#updateParts( );
	}

	/**
	 * @param {string} role - one of AvatarModule.roles
	 * @returns {boolean} true if hidden locally
	 */
	isHidden ( role ) {
		return this.#hidden.has( role );
	}

	/**
	 * Shows the part views again before they are given back to the registry.
	 */
	delete ( ) {
		this.removeEventListener( "childadded", this.#onChildAdded );
		this.#releasePartViews( );

		super.delete( );
	}

	/**
	 * Sets the visibility of the part views, shows again the views that lost their role.
	 */
	#updateParts ( ) {
		const parts = this.module.parts;
		const tracked = this.module.tracked;
		const partViews = new Map( );

		for ( const [ role, UUID ] of Object.entries( parts ) ) {
			const view = UUID ? this._registry?.getView( UUID ) : undefined;
			if ( view?.parent !== this ) {
				continue;
			}

			view.visible = !!tracked[ AvatarView.trackedBy[ role ] ] && !this.#hidden.has( role );
			partViews.set( role, view );
		}

		const kept = new Set( partViews.values( ) );
		for ( const view of this.#partViews.values( ) ) {
			if ( !kept.has( view ) ) {
				view.visible = true;
			}
		}

		this.#partViews = partViews;
		this.#solveBody( );
	}

	/**
	 * Poses the chest part skeleton, if any, from the head and the tracked hands.
	 */
	#solveBody ( ) {
		const chest = this.#partViews.get( AvatarModule.roles.chest );
		if ( chest === undefined ) {
			return;
		}

		if ( this.#ik?.root !== chest || !this.#ik.attached ) {
			this.#ik = AvatarIK.find( chest );
		}
		if ( this.#ik === undefined ) {
			return;
		}

		const tracked = this.module.tracked;
		const target = ( role ) => tracked[ role ] ? this.#partViews.get( role ) : undefined;
		this.#ik.solve( {
			chest,
			head: target( AvatarModule.roles.head ),
			left: target( AvatarModule.roles.left ),
			right: target( AvatarModule.roles.right ),
			headHidden: this.#hidden.has( AvatarModule.roles.head ),
		} );
	}

	/** Shows every part view whose visibility was set here. */
	#releasePartViews ( ) {
		for ( const view of this.#partViews.values( ) ) {
			view.visible = true;
		}
		this.#partViews.clear( );
		this.#ik = undefined;
	}
}

ViewTypes.register( AvatarView );
