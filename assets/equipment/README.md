# Equipment photos

The onboarding equipment tiles show one photo per piece of kit. Until a photo is here, the tile
falls back to its line drawing.

## Files

Square PNGs, 512 × 512, with a transparent background, named after the equipment id:

| File | Shows |
| --- | --- |
| `bodyweight.png` | A pull-up bar, or a person-free yoga mat with a bar |
| `dumbbell.png` | A pair of hex dumbbells |
| `barbell.png` | An Olympic barbell with plates |
| `kettlebell.png` | A kettlebell |
| `bands.png` | A coiled set of resistance bands |
| `ezBar.png` | An EZ curl bar |
| `cable.png` | A cable stack with a handle |
| `machine.png` | A selectorised leg press or chest press |
| `medicineBall.png` | A medicine ball |
| `stabilityBall.png` | A stability (Swiss) ball |
| `foamRoller.png` | A foam roller |
| `specialty.png` | A plyo box, or a sled |
| `strongman.png` | An atlas stone, or a log bar |

## Style, so they match

Use the same prompt for every image and change only the subject:

> Studio product photo of a single [SUBJECT], three-quarter view from slightly above, centred,
> filling about 70% of the frame. Clean matte finish in white, light grey and graphite, with one
> subtle electric-blue (#007BF5) accent. Soft, even lighting from the top left, a gentle contact
> shadow, no other props, no text or logos, transparent background. Minimal, modern, sci-fi
> product-render feel.

## Wiring them in

Add each file to `PHOTOS` in `src/components/onboarding/EquipmentTile.tsx`:

```ts
const PHOTOS: Partial<Record<EquipmentId, ImageSource>> = {
  dumbbell: require('../../../assets/equipment/dumbbell.png'),
  // ...
};
```
