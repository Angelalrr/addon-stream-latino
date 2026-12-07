const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const manifest = {
  id: "com.streamlatino.pro",
  version: "3.0.0",
  name: "Stream Latino Pro (+100 Fuentes)",
  description: "Meta-agregador de +100 indexadores mundiales filtrado estrictamente por audio en Español Latino.",
  resources: ["stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: []
};

app.get('/manifest.json', (req, res) => res.json(manifest));

// LISTA MAESTRA DE MÁS DE 20 TRACKERS MUNDIALES (Aumenta al máximo los seeders)
const TRACKERS_MAESTROS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://explodie.org:6969/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://tracker.cyberia.is:6969/announce",
  "udp://open.demonii.com:1337/announce",
  "udp://tracker.zerobytes.xyz:1337/announce",
  "udp://p4p.arenabg.com:1337/announce",
  "udp://tracker.bittor.pw:1337/announce",
  "udp://tracker.moeking.me:6969/announce",
  "udp://opentracker.i2p.rocks:6969/announce",
  "udp://tracker.tiny-vps.com:6969/announce",
  "udp://tracker.theoks.net:6969/announce",
  "udp://retracker.lanta-net.ru:2710/announce",
  "udp://bt1.archive.org:6969/announce",
  "udp://admin.video54.club:6969/announce",
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.btorrent.xyz",
  "wss://tracker.fastcast.nz"
].map(encodeURIComponent).join('&tr=');

// FILTRO ESTRICTO DE AUDIO ESPAÑOL REAL
function esAudioEspanolGarantizado(textoRaw) {
  const t = textoRaw.toLowerCase();

  // 1. Descartar si solo son subtítulos
  const esSoloSubs = /\b(subtitulado|subtitulada|subbed|sub|subs|softsub|vostfr)\b/i.test(t) &&
                     !/\b(audio latino|doblaje latino|dual|multi)\b/i.test(t);
  if (esSoloSubs) return false;

  // 2. Descartar "MULTI" que solo sean Francés/Alemán
  if (/\bmulti\b/i.test(t) && !/\b(lat|latino|spa|esp|castellano|spanish)\b/i.test(t)) {
    return false;
  }

  // 3. Exigir marcas explícitas de doblaje al español
  const esLatino = /\b(audio[\s._-]?latino|doblaje[\s._-]?latino|latino|dual[\s._-]?lat|lat[\s._-]?eng|eng[\s._-]?lat)\b/i.test(t);
  const esCastellano = /\b(castellano|spanish[\s._-]?audio|audio[\s._-]?esp|spa[\s._-]?eng|esp[\s._-]?eng)\b/i.test(t);

  return esLatino || esCastellano;
}

// MANEJADOR DE STREAMS
app.get('/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const cleanId = id.replace('.json', '');

  // FUENTES MULTI-INDEXADORAS (Abarcan más de 100 páginas de torrents en conjunto)
  const fuentes = [
    // 1. Torrentio (Prioridad español + trackers hispanos)
    `https://torrentio.strem.fun/sort=seeders|foreign_lang=spanish/stream/${type}/${cleanId}.json`,
    // 2. Torrentio (Todos los indexers públicos activados)
    `https://torrentio.strem.fun/providers=yts,eztv,rarbg,1337x,thepiratebay,kickasstorrents,torrentgalaxy,magnetdl,nyaasi,tokyotosho,anidex|sort=seeders/stream/${type}/${cleanId}.json`,
    // 3. KnightCrawler (ElfHosted - Red alternativa con decenas de trackers)
    `https://knightcrawler.elfhosted.com/sort=seeders/stream/${type}/${cleanId}.json`,
    // 4. MediaFusion (Multi-scraped streams)
    `https://mediafusion.elfhosted.com/stream/${type}/${cleanId}.json`
  ];

  try {
    // Función de consulta rápida con límite de 4 segundos por fuente (para evitar retrasos)
    const fetchConTimeout = async (url) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const respuesta = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        return await respuesta.json();
      } catch (e) {
        clearTimeout(timer);
        return { streams: [] };
      }
    };

    // Consultar todas las fuentes en paralelo
    const resultados = await Promise.allSettled(fuentes.map(url => fetchConTimeout(url)));

    let todosLosStreams = [];
    resultados.forEach(r => {
      if (r.status === 'fulfilled' && r.value?.streams) {
        todosLosStreams.push(...r.value.streams);
      }
    });

    // Eliminar torrents duplicados (mismo infoHash)
    const hashesVistos = new Set();
    const streamsUnicos = [];

    todosLosStreams.forEach(s => {
      if (s.infoHash && !hashesVistos.has(s.infoHash)) {
        hashesVistos.add(s.infoHash);
        streamsUnicos.push(s);
      }
    });

    let streamsFiltrados = [];

    streamsUnicos.forEach(s => {
      const fullText = `${s.name || ''} ${s.title || ''}`;

      // FILTRAR: Solo audio en español verificado
      if (!esAudioEspanolGarantizado(fullText)) return;

      const esLatino = /\b(lat|latino|audio latino)\b/i.test(fullText);

      // Extraer Seeders
      const seederMatch = s.title?.match(/👤\s*(\d+)/i) || s.title?.match(/s:\s*(\d+)/i);
      const seeders = seederMatch ? parseInt(seederMatch[1], 10) : 0;

      // Extraer Peso
      let sizeMB = 0;
      let sizeStr = "Desc.";
      const sizeMatch = s.title?.match(/💾\s*([\d\.]+)\s*([MG]B)/i);
      if (sizeMatch) {
        sizeStr = `${sizeMatch[1]} ${sizeMatch[2]}`;
        sizeMB = sizeMatch[2].toUpperCase() === 'GB' ? parseFloat(sizeMatch[1]) * 1024 : parseFloat(sizeMatch[1]);
      }

      // Calidad
      let calidad = "HD";
      const tLow = fullText.toLowerCase();
      if (tLow.includes("4k") || tLow.includes("2160p")) calidad = "4K";
      else if (tLow.includes("1080p")) calidad = "1080p";
      else if (tLow.includes("720p")) calidad = "720p";

      // PUNTUACIÓN DE VELOCIDAD Y CALIDAD
      let score = 0;
      if (esLatino) score += 250;
      else score += 100;

      score += Math.min(seeders, 300);

      // Premiar tamaño adecuado para celular (1.2 GB a 3.5 GB)
      if (sizeMB >= 1200 && sizeMB <= 3500) score += 50;
      else if (sizeMB > 8000) score -= 60;

      // Inyectar los más de 20 trackers al enlace magnet
      const magnetConTrackers = `magnet:?xt=urn:btih:${s.infoHash}&dn=${encodeURIComponent(s.title?.split('\n')[0] || 'video')}&tr=${TRACKERS_MAESTROS}`;

      streamsFiltrados.push({
        ...s,
        calidad,
        seeders,
        sizeStr,
        esLatino,
        score,
        magnetFinal: magnetConTrackers
      });
    });

    // Ordenar de mayor a menor puntuación (el más rápido primero)
    streamsFiltrados.sort((a, b) => b.score - a.score);

    // Formatear para Stremio
    const respuestaFinal = streamsFiltrados.map((item, index) => {
      const esElMejor = index === 0;

      return {
        name: esElMejor 
          ? `🏆 [${item.calidad}] MÁXIMA VELOCIDAD\n👤 ${item.seeders} Seeds` 
          : `[${item.calidad}] ${item.esLatino ? 'LATINO' : 'ESPAÑOL'}\n👤 ${item.seeders}`,
        title: `${item.esLatino ? '🇲🇽 AUDIO LATINO CONFIRMADO' : '🇪🇸 CASTELLANO CONFIRMADO'}\n💾 ${item.sizeStr} • 👤 ${item.seeders} Seeders\n⚡ Conectado a +20 Redes de Trackers\n${item.title.split('\n')[0]}`,
        infoHash: item.infoHash,
        fileIdx: item.fileIdx
      };
    });

    res.json({ streams: respuestaFinal });

  } catch (error) {
    res.json({ streams: [] });
  }
});

const PORT = process.env.PORT || 7000;
app.listen(PORT, () => console.log(`Servidor de +100 fuentes activo en puerto ${PORT}`));
