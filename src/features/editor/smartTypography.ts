import { Extension, textInputRule } from '@tiptap/react';

/**
 * Book typography while typing: curly quotes, em dashes and ellipses.
 * Undo (Ctrl+Z) immediately after a replacement restores the straight characters.
 */
export const SmartTypography = Extension.create({
  name: 'smartTypography',

  addInputRules() {
    return [
      // Opening quotes follow a line start, a space or an opening bracket; everything else closes.
      textInputRule({ find: /(?:^|[\s{[(<'"‘“])(")$/, replace: '“' }),
      textInputRule({ find: /"$/, replace: '”' }),
      textInputRule({ find: /(?:^|[\s{[(<'"‘“])(')$/, replace: '‘' }),
      textInputRule({ find: /'$/, replace: '’' }),
      textInputRule({ find: /--$/, replace: '—' }),
      textInputRule({ find: /\.\.\.$/, replace: '…' }),
    ];
  },
});
