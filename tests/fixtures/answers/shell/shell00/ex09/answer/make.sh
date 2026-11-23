printf 'le chat\ndort\nsur le lit\n' > a
printf 'le chat\nmange\nsur le lit\nen silence\n' > b
diff a b > sw.diff
rm a b
