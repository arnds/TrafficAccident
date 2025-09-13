/**
 * Extract frames from video with even sampling and compute motion scores
 * Then select accident-candidate frames based on motion spikes.
 */

export async function extractFrames(file, { targetWidth = 640, samples = 60 } = {}) {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.src = url
  video.muted = true
  video.crossOrigin = 'anonymous'

  await new Promise((res, rej)=>{
    video.onloadedmetadata = ()=> res()
    video.onerror = ()=> rej(new Error('تعذر تحميل الفيديو'))
  })

  const duration = video.duration
  const w = targetWidth
  const h = Math.round((targetWidth / video.videoWidth) * video.videoHeight)

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  canvas.width = w
  canvas.height = h

  const frames = []
  const times = Array.from({length: samples}, (_,i)=> (i+0.5) * (duration / samples))

  for (let t of times) {
    await new Promise((res)=>{
      video.currentTime = Math.min(t, duration - 0.05)
      video.onseeked = ()=>{
        ctx.drawImage(video, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.6)
        const imageData = ctx.getImageData(0,0,w,h)
        frames.push({ time: t, dataUrl, imageData })
        res()
      }
    })
  }

  URL.revokeObjectURL(url)
  return frames
}

function grayscale(imgData) {
  const arr = imgData.data
  const gs = new Uint8ClampedArray(imgData.width * imgData.height)
  for (let i=0, j=0; i<arr.length; i+=4, j++) {
    const r = arr[i], g = arr[i+1], b = arr[i+2]
    gs[j] = (r*0.299 + g*0.587 + b*0.114) | 0
  }
  return { data: gs, width: imgData.width, height: imgData.height }
}

function motionScore(prev, curr) {
  if (!prev || !curr) return 0
  const p = grayscale(prev), c = grayscale(curr)
  let diffSum = 0
  const len = p.data.length
  for (let i=0;i<len;i++) {
    diffSum += Math.abs(p.data[i] - c.data[i])
  }
  return diffSum / len
}

export function selectAccidentFrames(frames, { maxFrames = 12, neighborhood = 1, topk = 12 } = {}) {
  if (!frames.length) return []
  // compute motion between consecutive frames
  const motion = [0]
  for (let i=1;i<frames.length;i++) {
    motion.push(motionScore(frames[i-1].imageData, frames[i].imageData))
  }
  // normalize
  const max = Math.max(...motion) || 1
  const scores = motion.map(v=> v / max)

  // pick indices by highest scores (spikes)
  const pairs = scores.map((s,idx)=>({idx, s})).sort((a,b)=> b.s - a.s)
  const chosen = new Set()
  for (let k=0; k<pairs.length && chosen.size < topk; k++) {
    const i = pairs[k].idx
    // add neighborhood
    for (let d=-neighborhood; d<=neighborhood; d++) {
      const j = i + d
      if (j>=0 && j<frames.length) chosen.add(j)
      if (chosen.size >= maxFrames) break
    }
    if (chosen.size >= maxFrames) break
  }

  const picked = Array.from(chosen).sort((a,b)=>a-b).map(i=> ({
    time: frames[i].time,
    dataUrl: frames[i].dataUrl,
    score: scores[i]
  }))
  return picked
}
