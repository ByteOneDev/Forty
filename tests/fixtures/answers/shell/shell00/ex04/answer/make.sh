mkdir boite
chmod 755 boite
echo "surprise" > boite/cadeau
chmod 600 boite/cadeau
ln -s boite/cadeau raccourci
tar -cf paquet.tar boite raccourci
rm -rf boite raccourci
