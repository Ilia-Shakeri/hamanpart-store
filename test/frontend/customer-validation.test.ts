import { expect,it } from 'vitest'
import { addressIssue,emailIssue,nameIssue,phoneIssue,plainPhone,plainPostal,postalIssue } from '../../src/customer-validation'

it('accepts local and international Iranian mobile formats in Persian and Arabic digits',()=>{
  for(const phone of ['۰۹۱۲۳۴۵۶۷۸۹','٠٩١٢٣٤٥٦٧٨٩','+98 (912) 345-6789','00989123456789'])expect(phoneIssue(phone)).toBe('')
  for(const phone of ['09123','+12025550123','02112345678'])expect(phoneIssue(phone)).toBeTruthy()
})
it('accepts ten postal digits and rejects repeated or non-digit postal codes',()=>{
  expect(postalIssue('۱۲۳۴۵۶۷۸۹۰')).toBe('')
  expect(postalIssue('١٢٣٤٥٦٧٨٩٠')).toBe('')
  for(const postal of ['0000000000','۱۲۳۴۵','12345abcde'])expect(postalIssue(postal)).toBeTruthy()
})
it.each(['9123456789','989123456789','+98 912 345 6789','0098-912-345-6789','0912.345.6789','0912\u200c345\u200c6789','\u202a۰۹۱۲۳۴۵۶۷۸۹\u202c'])('reads %s as the same mobile number',phone=>{
  expect(phoneIssue(phone)).toBe('');expect(plainPhone(phone)).toBe('09123456789')
})
it.each(['12345-67891','12345 67891',' ۱۲۳۴۵۶۷۸۹۱\u200f'])('reads %s as the same postal code',postal=>{
  expect(postalIssue(postal)).toBe('');expect(plainPostal(postal)).toBe('1234567891')
})
it('still refuses codes of the wrong length and foreign numbers',()=>{
  for(const postal of ['12345-6789','123456789012'])expect(postalIssue(postal)).toBe('کد پستی باید ۱۰ رقم باشد.')
  for(const phone of ['912345678','98123456789','091234567890'])expect(phoneIssue(phone)).toBeTruthy()
})
it('follows the server rules for names, emails and addresses',()=>{
  for(const email of ['a@bcd','a b@c.de','',' @x.y'])expect(emailIssue(email)).toBeTruthy()
  expect(emailIssue(' buyer@example.test\u200f')).toBe('')
  expect(nameIssue('\u200f ا')).toBeTruthy();expect(nameIssue('علی')).toBe('')
  expect(addressIssue(' '.repeat(12))).toBeTruthy();expect(addressIssue('تهران، پلاک ۱۲')).toBe('')
})
