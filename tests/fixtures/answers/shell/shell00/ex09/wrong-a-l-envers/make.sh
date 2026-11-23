printf 'le chat\ndort\nsur le lit\n' > a
printf 'le chat\nmange\nsur le lit\nen silence\n' > b
diff b a > sw.diff
rm a b
