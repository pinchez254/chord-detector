export namespace main {
	
	export class ChordEvent {
	    timestamp: number;
	    duration: number;
	    chord: string;
	
	    static createFrom(source: any = {}) {
	        return new ChordEvent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.timestamp = source["timestamp"];
	        this.duration = source["duration"];
	        this.chord = source["chord"];
	    }
	}
	export class SavedSong {
	    id: string;
	    title: string;
	    source: string;
	    sourceType: string;
	    chords: ChordEvent[];
	    duration: number;
	    // Go type: time
	    savedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new SavedSong(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.source = source["source"];
	        this.sourceType = source["sourceType"];
	        this.chords = this.convertValues(source["chords"], ChordEvent);
	        this.duration = source["duration"];
	        this.savedAt = this.convertValues(source["savedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TranscriptionJob {
	    id: string;
	    status: string;
	    progress: number;
	    error?: string;
	    chords?: ChordEvent[];
	    // Go type: time
	    createdAt: any;
	    title?: string;
	    source?: string;
	    sourceType?: string;
	    duration?: number;
	
	    static createFrom(source: any = {}) {
	        return new TranscriptionJob(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.status = source["status"];
	        this.progress = source["progress"];
	        this.error = source["error"];
	        this.chords = this.convertValues(source["chords"], ChordEvent);
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.title = source["title"];
	        this.source = source["source"];
	        this.sourceType = source["sourceType"];
	        this.duration = source["duration"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

