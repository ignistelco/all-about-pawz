'use client'

// Success Hub door (census SH.7 / List B6.3: connect the doors to the
// machinery that exists). The AutoPrice rule manager lives on the
// Pricing tab — this door renders it directly instead of posting a
// "Not launched yet" sign in front of it. (The rules' execution
// engine is the separate BL-8 build, List B6.2.)

export { default } from "../../../pricing/autoprice/page"
