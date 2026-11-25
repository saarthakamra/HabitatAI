import type { Category } from './model'

export const purposes = {
  bedroom: {label:'Bedroom', required:['bed','desk','wardrobe']},
  student: {label:'Student bedroom', required:['bed','desk','wardrobe','shelf','chair']},
  office: {label:'Home office', required:['desk','shelf','lamp','chair']},
  guest: {label:'Guest room', required:['bed','wardrobe','lamp','table']},
} satisfies Record<string,{label:string;required:Category[]}>
export type Purpose = keyof typeof purposes
