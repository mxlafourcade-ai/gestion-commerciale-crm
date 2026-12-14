// Transcription des enregistrements de rendez-vous en français, avec distinction des interlocuteurs.
// Par défaut : Mistral AI (Voxtral, hébergé dans l'UE). Tout service compatible avec l'API
// « /v1/audio/transcriptions » convient aussi (par ex. un Whisper auto-hébergé) via TRANSCRIPTION_URL.

export interface Transcripteur {
  readonly nom: string;
  transcrire(audio: Buffer, typeMime: string, nomFichier: string): Promise<string>;
}

export class TranscriptionNonConfiguree extends Error {
  constructor() {
    super("Transcription audio non configurée : renseignez MISTRAL_API_KEY (ou TRANSCRIPTION_URL pour un service auto-hébergé) dans le fichier .env.");
  }
}
export class TranscriptionIndisponible extends Error {}

interface Segment { text: string; speaker_id?: string | null }

/** Met en forme les segments : « Interlocuteur 1 : … », répliques consécutives regroupées. */
export function miseEnFormeSegments(segments: Segment[], texteSeul: string): string {
  if (!segments.length || !segments.some((s) => s.speaker_id)) return texteSeul.trim();
  const numeros = new Map<string, number>();
  const lignes: { qui: string; dit: string }[] = [];
  for (const s of segments) {
    const brut = s.speaker_id ?? "?";
    if (!numeros.has(brut)) numeros.set(brut, numeros.size + 1);
    const qui = brut === "?" ? "?" : `Interlocuteur ${numeros.get(brut)}`;
    const dit = s.text.trim();
    if (!dit) continue;
    const prec = lignes.at(-1);
    if (prec && prec.qui === qui) prec.dit += ` ${dit}`;
    else lignes.push({ qui, dit });
  }
  return lignes.map((l) => `${l.qui} : ${l.dit}`).join("\n");
}

export class TranscripteurHttp implements Transcripteur {
  constructor(
    private url: string,
    private cle: string | undefined,
    private modele: string,
    readonly nom: string,
    private fetchFn: typeof fetch = fetch,
  ) {}

  async transcrire(audio: Buffer, typeMime: string, nomFichier: string): Promise<string> {
    const form = new FormData();
    form.append("model", this.modele);
    form.append("file", new Blob([new Uint8Array(audio)], { type: typeMime }), nomFichier);
    form.append("language", "fr");
    form.append("diarize", "true");
    form.append("timestamp_granularities", "segment");
    let r: Response;
    try {
      r = await this.fetchFn(this.url, { method: "POST", headers: this.cle ? { Authorization: `Bearer ${this.cle}` } : {}, body: form, signal: AbortSignal.timeout(15 * 60_000) });
    } catch {
      throw new TranscriptionIndisponible("Impossible de joindre le service de transcription (connexion). L'enregistrement est conservé : réessayez plus tard.");
    }
    if (r.status === 401 || r.status === 403) throw new TranscriptionIndisponible("Clé du service de transcription refusée : vérifiez MISTRAL_API_KEY.");
    if (r.status === 413) throw new TranscriptionIndisponible("Enregistrement trop volumineux pour le service de transcription.");
    if (!r.ok) throw new TranscriptionIndisponible(`Le service de transcription a répondu ${r.status}. L'enregistrement est conservé : réessayez plus tard.`);
    const json = (await r.json()) as { text?: string; segments?: Segment[] };
    const texte = miseEnFormeSegments(json.segments ?? [], json.text ?? "");
    if (!texte) throw new TranscriptionIndisponible("Aucune parole reconnue dans l'enregistrement.");
    return texte;
  }
}

export function transcripteurParDefaut(): Transcripteur {
  const url = process.env.TRANSCRIPTION_URL;
  const cleMistral = process.env.MISTRAL_API_KEY;
  if (url) return new TranscripteurHttp(url, process.env.TRANSCRIPTION_CLE, process.env.TRANSCRIPTION_MODELE ?? "whisper-1", "Service auto-hébergé");
  if (cleMistral) return new TranscripteurHttp("https://api.mistral.ai/v1/audio/transcriptions", cleMistral, process.env.TRANSCRIPTION_MODELE ?? "voxtral-mini-latest", "Mistral AI (UE)");
  return { nom: "aucun", transcrire: async () => { throw new TranscriptionNonConfiguree(); } };
}
